'use strict';

const path = require('path');
const { ethers } = require('ethers');

// ── ABI – loaded from Hardhat artifacts (run `npm run compile` from repo root first)
// Falls back to a minimal inline ABI if artifacts are not present.
let PRINT_JOB_ABI;
try {
  PRINT_JOB_ABI = require(
    path.join(__dirname, '../../artifacts/contracts/PrintJob.sol/PrintJob.json')
  ).abi;
} catch {
  // Minimal human-readable ABI covering only the functions the agent needs.
  PRINT_JOB_ABI = [
    'function getJob(uint256 jobId) view returns (tuple(uint256 id, address owner, address printer, uint8 status, string ipfsCID, uint8 threshold, uint8 fragmentCount, uint256 expiry, uint256 createdAt))',
    'function getJobsByPrinter(address printer, uint256 fromIndex, uint256 limit) view returns (tuple(uint256 id, address owner, address printer, uint8 status, string ipfsCID, uint8 threshold, uint8 fragmentCount, uint256 expiry, uint256 createdAt)[])',
    'function claimJob(uint256 jobId)',
    'function completePrint(uint256 jobId)',
    'function cancelJob(uint256 jobId)',
    'function expireJob(uint256 jobId)',
    'function getKeyFragments(uint256 jobId) view returns (bytes[])',
    'event JobCreated(uint256 indexed jobId, address indexed owner, address indexed printer)',
    'event JobStatusChanged(uint256 indexed jobId, uint8 oldStatus, uint8 newStatus)',
  ];
}

// ── Module-level state ───────────────────────────────────────────────────────
let provider = null;
let signer = null;
let printJobContract = null;
let _assignedListener = null;

// ── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  const rpcUrl          = process.env.RPC_URL;
  const privateKey      = process.env.PRINTER_PRIVATE_KEY;
  const contractAddress = process.env.PRINT_JOB_CONTRACT_ADDRESS;

  if (!rpcUrl)           throw new Error('RPC_URL is not set in .env');
  if (!privateKey)       throw new Error('PRINTER_PRIVATE_KEY is not set in .env');
  if (!contractAddress)  throw new Error('PRINT_JOB_CONTRACT_ADDRESS is not set in .env');

  provider         = new ethers.JsonRpcProvider(rpcUrl);
  signer           = new ethers.Wallet(privateKey, provider);
  printJobContract = new ethers.Contract(contractAddress, PRINT_JOB_ABI, signer);

  // Confirm the node is reachable
  await provider.getBlockNumber();
}

// ── Accessors ─────────────────────────────────────────────────────────────────
function getAddress() {
  if (!signer) throw new Error('blockchainService not initialized – call init() first');
  return signer.address;
}

async function getNetwork() {
  if (!provider) throw new Error('blockchainService not initialized');
  const net = await provider.getNetwork();
  return { name: net.name, chainId: Number(net.chainId) };
}

// ── Data normalisation ───────────────────────────────────────────────────────
function _normalizeJob(raw) {
  return {
    id:            raw.id.toString(),
    owner:         raw.owner,
    printer:       raw.printer,
    status:        Number(raw.status),
    ipfsCID:       raw.ipfsCID,
    threshold:     Number(raw.threshold),
    fragmentCount: Number(raw.fragmentCount),
    expiry:        Number(raw.expiry),
    createdAt:     Number(raw.createdAt),
  };
}

// ── Contract read calls ──────────────────────────────────────────────────────
async function getJob(jobId) {
  const raw = await printJobContract.getJob(jobId);
  return _normalizeJob(raw);
}

async function getAssignedJobs(printerAddress, fromIndex = 0, limit = 50) {
  // getJobsByPrinter returns uint256[] of job IDs, not full structs.
  const jobIds = await printJobContract.getJobsByPrinter(
    printerAddress,
    BigInt(fromIndex),
    BigInt(limit),
  );
  if (!jobIds || jobIds.length === 0) return [];
  const jobs = await Promise.all(Array.from(jobIds).map((id) => getJob(id)));
  return jobs;
}

/**
 * Returns the key fragments for a CLAIMED job.
 * Only callable by the assigned printer while job is CLAIMED.
 * @returns {Buffer[]}
 */
async function getKeyFragments(jobId) {
  const fragments = await printJobContract.getKeyFragments(jobId);
  // ethers v6 may return bytes[] as Uint8Array[] or hex string[] – handle both.
  return fragments.map((f) => {
    if (typeof f === 'string') return Buffer.from(f.slice(2), 'hex');
    return Buffer.from(f);
  });
}

// ── Contract write calls ─────────────────────────────────────────────────────
async function claimJob(jobId) {
  const tx = await printJobContract.claimJob(jobId);
  await tx.wait();
}

async function completePrint(jobId) {
  const tx = await printJobContract.completePrint(jobId);
  await tx.wait();
}

async function cancelJob(jobId) {
  const tx = await printJobContract.cancelJob(jobId);
  await tx.wait();
}

// ── Event listener ───────────────────────────────────────────────────────────
/**
 * Subscribe to JobCreated events where printer == printerAddress.
 * Calls back with the jobId (BigInt) of each newly assigned job.
 */
function onJobAssigned(printerAddress, callback) {
  if (!printJobContract) throw new Error('blockchainService not initialized');
  const filter = printJobContract.filters.JobCreated(null, null, printerAddress);
  // ethers v6: DeferredTopicFilter listeners receive a single ContractEventPayload
  // object, not spread args.  The decoded args live in payload.args[].
  _assignedListener = (eventPayload) => {
    const jobId = BigInt(eventPayload.args[0]);
    callback(jobId);
  };
  printJobContract.on(filter, _assignedListener);
}

function cleanup() {
  if (printJobContract && _assignedListener) {
    try {
      printJobContract.off(printJobContract.filters.JobCreated(), _assignedListener);
    } catch (_) { /* best effort */ }
  }
  provider = null;
  signer = null;
  printJobContract = null;
}

module.exports = {
  init,
  getAddress,
  getNetwork,
  getJob,
  getAssignedJobs,
  getKeyFragments,
  claimJob,
  completePrint,
  cancelJob,
  onJobAssigned,
  cleanup,
};
