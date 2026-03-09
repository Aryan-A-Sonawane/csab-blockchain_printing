// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./PrintRegistry.sol";

/**
 * @title PrintJob
 * @notice Core contract managing the lifecycle of a secure print job.
 *
 * ── Security Model ──────────────────────────────────────────────────────────
 *  1. The document owner encrypts the file with AES-256-GCM off-chain.
 *  2. The AES key is split with Shamir's Secret Sharing into N shares.
 *  3. Each share is individually encrypted with the printer's RSA public key.
 *  4. The AES-encrypted ciphertext is uploaded to IPFS; the CID is stored here.
 *  5. The RSA-encrypted Shamir shares are stored on-chain (visible but unreadable
 *     to anyone without the printer's RSA private key).
 *  6. The printer claims the job, fetches & decrypts shares, reconstructs the
 *     AES key in RAM, decrypts and prints — never writing plaintext to disk.
 *  7. On completePrint(), all key material is destroyed from contract storage.
 *
 * ── Job Lifecycle ────────────────────────────────────────────────────────────
 *   createJob()    → PENDING
 *   claimJob()     → CLAIMED    (assigned printer only, before expiry)
 *   completePrint()→ COMPLETED  (assigned printer only, key material destroyed)
 *   cancelJob()    → CANCELLED  (owner only, while PENDING)
 *   expireJob()    → EXPIRED    (anyone, after expiryTime, while PENDING)
 */
contract PrintJob {

    // ── Types ────────────────────────────────────────────────────────────────

    enum Status { PENDING, CLAIMED, COMPLETED, CANCELLED, EXPIRED }

    struct Job {
        uint256 id;
        address owner;
        address printer;
        /// @dev IPFS CID of the AES-256-GCM encrypted document ciphertext.
        ///      Cleared after the job is finalised (completed/cancelled/expired).
        string ipfsCID;
        /// @dev Shamir secret shares, each RSA-encrypted with the printer's public key.
        ///      Destroyed once the job reaches a terminal state.
        bytes[] keyFragments;
        /// @dev Minimum shares required to reconstruct the AES key (Shamir threshold k).
        uint256 threshold;
        uint256 expiryTime;
        Status status;
        uint256 createdAt;
        uint256 completedAt;
    }

    // ── State ─────────────────────────────────────────────────────────────────

    PrintRegistry public immutable registry;
    uint256 public jobCount;
    mapping(uint256 => Job) private jobs;

    // ── Events ────────────────────────────────────────────────────────────────

    event JobCreated(
        uint256 indexed jobId,
        address indexed owner,
        address indexed printer,
        string ipfsCID,
        uint256 expiryTime
    );
    event JobClaimed(uint256 indexed jobId, address indexed printer, uint256 claimedAt);
    event JobCompleted(uint256 indexed jobId, uint256 completedAt);
    event JobCancelled(uint256 indexed jobId, uint256 cancelledAt);
    event JobExpired(uint256 indexed jobId, uint256 expiredAt);

    // ── Modifiers ─────────────────────────────────────────────────────────────

    modifier jobExists(uint256 jobId) {
        require(jobId < jobCount, "PrintJob: job does not exist");
        _;
    }

    modifier onlyJobOwner(uint256 jobId) {
        require(jobs[jobId].owner == msg.sender, "PrintJob: not job owner");
        _;
    }

    modifier onlyAssignedPrinter(uint256 jobId) {
        require(jobs[jobId].printer == msg.sender, "PrintJob: not assigned printer");
        _;
    }

    // ── Constructor ───────────────────────────────────────────────────────────

    constructor(address registryAddress) {
        require(registryAddress != address(0), "PrintJob: invalid registry address");
        registry = PrintRegistry(registryAddress);
    }

    // ── Write functions ───────────────────────────────────────────────────────

    /**
     * @notice Create a new secure print job.
     *
     * @param ipfsCID        IPFS CID of the AES-256-GCM encrypted document.
     * @param keyFragments   Shamir shares of the AES key, each RSA-encrypted with
     *                       the printer's public key.  Minimum 2, maximum 10.
     * @param threshold      Minimum shares needed to reconstruct the AES key.
     *                       Must be >= 2 and <= keyFragments.length.
     * @param printer        Wallet address of the assigned print shop.
     * @param expiryDuration Seconds until the job expires (5 minutes – 24 hours).
     *
     * @return jobId  Unique identifier for the new job.
     */
    function createJob(
        string calldata ipfsCID,
        bytes[] calldata keyFragments,
        uint256 threshold,
        address printer,
        uint256 expiryDuration
    ) external returns (uint256 jobId) {
        require(bytes(ipfsCID).length > 0, "PrintJob: CID required");
        require(keyFragments.length >= 2 && keyFragments.length <= 10, "PrintJob: fragments must be 2-10");
        require(threshold >= 2 && threshold <= keyFragments.length, "PrintJob: invalid threshold");
        require(printer != address(0), "PrintJob: zero printer address");
        require(printer != msg.sender, "PrintJob: owner cannot be printer");
        require(registry.isRegistered(printer), "PrintJob: printer not in registry");
        require(
            expiryDuration >= 5 minutes && expiryDuration <= 24 hours,
            "PrintJob: expiry must be 5 min to 24 hrs"
        );

        jobId = jobCount++;
        Job storage job = jobs[jobId];
        job.id = jobId;
        job.owner = msg.sender;
        job.printer = printer;
        job.ipfsCID = ipfsCID;
        job.threshold = threshold;
        job.expiryTime = block.timestamp + expiryDuration;
        job.status = Status.PENDING;
        job.createdAt = block.timestamp;

        for (uint256 i = 0; i < keyFragments.length; i++) {
            require(keyFragments[i].length > 0, "PrintJob: empty fragment");
            job.keyFragments.push(keyFragments[i]);
        }

        emit JobCreated(jobId, msg.sender, printer, ipfsCID, job.expiryTime);
    }

    /**
     * @notice Printer claims a PENDING job to begin processing.
     *         Only the assigned, registered printer may call this.
     *         Claiming locks the job — the owner can no longer cancel.
     *
     * @param jobId  ID of the job to claim.
     */
    function claimJob(uint256 jobId)
        external
        jobExists(jobId)
        onlyAssignedPrinter(jobId)
    {
        Job storage job = jobs[jobId];
        require(job.status == Status.PENDING, "PrintJob: job not PENDING");
        require(block.timestamp < job.expiryTime, "PrintJob: job expired");
        require(registry.isRegistered(msg.sender), "PrintJob: printer not registered");

        job.status = Status.CLAIMED;
        emit JobClaimed(jobId, msg.sender, block.timestamp);
    }

    /**
     * @notice Printer signals that the document has been physically printed.
     *         Destroys all key material from contract storage.
     *         Only the assigned printer may call this on a CLAIMED job.
     *
     * @param jobId  ID of the job to complete.
     */
    function completePrint(uint256 jobId)
        external
        jobExists(jobId)
        onlyAssignedPrinter(jobId)
    {
        Job storage job = jobs[jobId];
        require(job.status == Status.CLAIMED, "PrintJob: job not CLAIMED");

        job.status = Status.COMPLETED;
        job.completedAt = block.timestamp;

        _destroyKeyMaterial(job);

        emit JobCompleted(jobId, block.timestamp);
    }

    /**
     * @notice Owner cancels a PENDING job before it is claimed.
     *         Key material is destroyed immediately.
     *
     * @param jobId  ID of the job to cancel.
     */
    function cancelJob(uint256 jobId)
        external
        jobExists(jobId)
        onlyJobOwner(jobId)
    {
        Job storage job = jobs[jobId];
        require(job.status == Status.PENDING, "PrintJob: can only cancel PENDING job");

        job.status = Status.CANCELLED;

        _destroyKeyMaterial(job);

        emit JobCancelled(jobId, block.timestamp);
    }

    /**
     * @notice Mark a PENDING job as expired once its expiry time has passed.
     *         Can be called by anyone — incentivises timely cleanup.
     *         Key material is destroyed on expiry.
     *
     * @param jobId  ID of the job to expire.
     */
    function expireJob(uint256 jobId) external jobExists(jobId) {
        Job storage job = jobs[jobId];
        require(job.status == Status.PENDING, "PrintJob: job not PENDING");
        require(block.timestamp >= job.expiryTime, "PrintJob: not yet expired");

        job.status = Status.EXPIRED;

        _destroyKeyMaterial(job);

        emit JobExpired(jobId, block.timestamp);
    }

    // ── View functions ────────────────────────────────────────────────────────

    /**
     * @notice Retrieve the encrypted Shamir key fragments for a CLAIMED job.
     *         Restricted to the assigned printer only.
     *         Fragments are only accessible while the job is in CLAIMED state —
     *         they are deleted after completePrint().
     *
     * @param jobId  ID of the claimed job.
     * @return       Array of RSA-encrypted Shamir shares.
     */
    function getKeyFragments(uint256 jobId)
        external
        view
        jobExists(jobId)
        onlyAssignedPrinter(jobId)
        returns (bytes[] memory)
    {
        Job storage job = jobs[jobId];
        require(job.status == Status.CLAIMED, "PrintJob: fragments only available for CLAIMED jobs");
        return job.keyFragments;
    }

    /**
     * @notice Get job metadata (without key fragment data).
     *
     * @param jobId  ID of the job to query.
     */
    function getJob(uint256 jobId)
        external
        view
        jobExists(jobId)
        returns (
            uint256 id,
            address jobOwner,
            address printer,
            string memory ipfsCID,
            uint256 threshold,
            uint256 fragmentCount,
            uint256 expiryTime,
            Status status,
            uint256 createdAt,
            uint256 completedAt
        )
    {
        Job storage job = jobs[jobId];
        return (
            job.id,
            job.owner,
            job.printer,
            job.ipfsCID,
            job.threshold,
            job.keyFragments.length,
            job.expiryTime,
            job.status,
            job.createdAt,
            job.completedAt
        );
    }

    /**
     * @notice Paginated list of job IDs belonging to a given owner.
     *
     * @param ownerAddr  Address to query.
     * @param fromIndex  Start index (inclusive) in the global job array.
     * @param limit      Maximum number of jobs to scan.
     */
    function getJobsByOwner(
        address ownerAddr,
        uint256 fromIndex,
        uint256 limit
    ) external view returns (uint256[] memory jobIds) {
        uint256 end = fromIndex + limit > jobCount ? jobCount : fromIndex + limit;

        uint256 count = 0;
        for (uint256 i = fromIndex; i < end; i++) {
            if (jobs[i].owner == ownerAddr) count++;
        }

        jobIds = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = fromIndex; i < end; i++) {
            if (jobs[i].owner == ownerAddr) {
                jobIds[idx++] = i;
            }
        }
    }

    /**
     * @notice Paginated list of job IDs assigned to a given printer.
     *
     * @param printerAddr  Printer wallet to query.
     * @param fromIndex    Start index (inclusive) in the global job array.
     * @param limit        Maximum number of jobs to scan.
     */
    function getJobsByPrinter(
        address printerAddr,
        uint256 fromIndex,
        uint256 limit
    ) external view returns (uint256[] memory jobIds) {
        uint256 end = fromIndex + limit > jobCount ? jobCount : fromIndex + limit;

        uint256 count = 0;
        for (uint256 i = fromIndex; i < end; i++) {
            if (jobs[i].printer == printerAddr) count++;
        }

        jobIds = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = fromIndex; i < end; i++) {
            if (jobs[i].printer == printerAddr) {
                jobIds[idx++] = i;
            }
        }
    }

    // ── Internal helpers ──────────────────────────────────────────────────────

    /**
     * @dev Overwrite and delete all key material from a job's storage slot.
     *      This prevents on-chain forensic recovery of key fragments after
     *      a job is finalised.
     */
    function _destroyKeyMaterial(Job storage job) private {
        uint256 len = job.keyFragments.length;
        for (uint256 i = 0; i < len; i++) {
            delete job.keyFragments[i];
        }
        delete job.keyFragments;
        job.ipfsCID = "";
    }
}
