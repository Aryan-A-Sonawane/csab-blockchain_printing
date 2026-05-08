'use strict';

const path = require('path');
const { ethers } = require('ethers');

// ── ABI – loaded from Hardhat artifacts (run `npm run compile` from repo root first)
// Falls back to a hand-written ABI that mirrors PrintJob.sol exactly if artifacts
// are not present. The fallback MUST stay in sync with the contract; out-of-sync
// shapes silently break decoding (raw.owner === undefined etc).
let PRINT_JOB_ABI;
try {
  PRINT_JOB_ABI = require(
    path.join(__dirname, '../../artifacts/contracts/PrintJob.sol/PrintJob.json')
  ).abi;
} catch {
  PRINT_JOB_ABI = [
    // getJob returns 10 named values (matches contract exactly)
    'function getJob(uint256 jobId) view returns (uint256 id, address jobOwner, address printer, string ipfsCID, uint256 threshold, uint256 fragmentCount, uint256 expiryTime, uint8 status, uint256 createdAt, uint256 completedAt)',
    // getJobsByPrinter returns uint256[] (job IDs), not full structs
    'function getJobsByPrinter(address printerAddr, uint256 fromIndex, uint256 limit) view returns (uint256[])',
    'function claimJob(uint256 jobId)',
    'function completePrint(uint256 jobId)',
    'function cancelJob(uint256 jobId)',
    'function expireJob(uint256 jobId)',
    'function getKeyFragments(uint256 jobId) view returns (bytes[])',
    'event JobCreated(uint256 indexed jobId, address indexed owner, address indexed printer, string ipfsCID, uint256 expiryTime)',
    'event JobClaimed(uint256 indexed jobId, address indexed printer, uint256 claimedAt)',
    'event JobCompleted(uint256 indexed jobId, uint256 completedAt)',
    'event JobCancelled(uint256 indexed jobId, uint256 cancelledAt)',
    'event JobExpired(uint256 indexed jobId, uint256 expiredAt)',
  ];
}

// PrintRegistry — used by the agent to verify its own wallet is registered as
// an active shop before accepting any jobs. Same artifacts-then-fallback flow.
let PRINT_REGISTRY_ABI;
try {
  PRINT_REGISTRY_ABI = require(
    path.join(__dirname, '../../artifacts/contracts/PrintRegistry.sol/PrintRegistry.json')
  ).abi;
} catch {
  PRINT_REGISTRY_ABI = [
    'function isRegistered(address wallet) view returns (bool)',
    'function getShop(address wallet) view returns (tuple(address wallet, string name, string location, bool active, uint256 registeredAt))',
    'event ShopRegistered(address indexed wallet, string name, string location)',
    'event ShopDeregistered(address indexed wallet)',
  ];
}

// ── Module-level state ───────────────────────────────────────────────────────
let provider = null;
let signer = null;
let printJobContract = null;
let registryContract = null;
let _assignedListener = null;
let _shopRegisteredListener = null;
let _shopDeregisteredListener = null;

// ── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  const rpcUrl          = process.env.RPC_URL;
  const privateKey      = process.env.PRINTER_PRIVATE_KEY;
  const contractAddress = process.env.PRINT_JOB_CONTRACT_ADDRESS;
  const registryAddress = process.env.PRINT_REGISTRY_ADDRESS;

  if (!rpcUrl)           throw new Error('RPC_URL is not set in .env');
  if (!privateKey)       throw new Error('PRINTER_PRIVATE_KEY is not set in .env');
  if (!contractAddress)  throw new Error('PRINT_JOB_CONTRACT_ADDRESS is not set in .env');
  if (!registryAddress)  throw new Error('PRINT_REGISTRY_ADDRESS is not set in .env');

  provider         = new ethers.JsonRpcProvider(rpcUrl);
  signer           = new ethers.Wallet(privateKey, provider);
  printJobContract = new ethers.Contract(contractAddress, PRINT_JOB_ABI, signer);
  registryContract = new ethers.Contract(registryAddress, PRINT_REGISTRY_ABI, signer);

  // Confirm the node is reachable
  await provider.getBlockNumber();
}

// ── Shop authentication ──────────────────────────────────────────────────────
/**
 * Verifies that the agent's wallet is currently registered as an ACTIVE shop
 * in PrintRegistry. Returns the on-chain shop record (name + location) on
 * success. The agent uses this to gate every job action — an unregistered
 * wallet never reaches the print path.
 *
 * @returns {Promise<{ok:boolean, shop?:object, error?:string}>}
 */
async function verifyShop() {
  if (!registryContract || !signer) {
    return { ok: false, error: 'blockchainService not initialised' };
  }
  const wallet = signer.address;
  try {
    const isReg = await registryContract.isRegistered(wallet);
    if (!isReg) {
      return {
        ok: false,
        error: `Wallet ${wallet} is not registered as a shop in PrintRegistry. ` +
               `Visit /shop/register in the web app to register first.`,
      };
    }
    const shopStruct = await registryContract.getShop(wallet);
    return {
      ok: true,
      shop: {
        wallet:        shopStruct.wallet,
        name:          shopStruct.name,
        location:      shopStruct.location,
        active:        shopStruct.active,
        registeredAt:  Number(shopStruct.registeredAt),
      },
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Subscribe to ShopRegistered / ShopDeregistered events for THIS agent's
 * wallet. Triggers `cb` whenever the agent's auth status changes on-chain so
 * the UI can refresh without a manual reload.
 */
function onShopAuthChange(cb) {
  if (!registryContract || !signer) return;
  const wallet = signer.address;

  _shopRegisteredListener = (eventPayload) => {
    if (eventPayload && eventPayload.args && eventPayload.args[0]?.toLowerCase() === wallet.toLowerCase()) {
      cb('registered');
    }
  };
  _shopDeregisteredListener = (eventPayload) => {
    if (eventPayload && eventPayload.args && eventPayload.args[0]?.toLowerCase() === wallet.toLowerCase()) {
      cb('deregistered');
    }
  };

  try {
    registryContract.on(
      registryContract.filters.ShopRegistered(wallet),
      _shopRegisteredListener
    );
    registryContract.on(
      registryContract.filters.ShopDeregistered(wallet),
      _shopDeregisteredListener
    );
  } catch (_) { /* best effort */ }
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
// PrintJob.sol::getJob returns named values: jobOwner, expiryTime, completedAt.
// ethers v6 attaches those names to the result, so reading raw.owner / raw.expiry
// would yield undefined. Map them to the agent UI's shorter names here.
function _normalizeJob(raw) {
  return {
    id:            raw.id.toString(),
    owner:         raw.jobOwner,
    printer:       raw.printer,
    status:        Number(raw.status),
    ipfsCID:       raw.ipfsCID,
    threshold:     Number(raw.threshold),
    fragmentCount: Number(raw.fragmentCount),
    expiry:        Number(raw.expiryTime),
    createdAt:     Number(raw.createdAt),
    completedAt:   Number(raw.completedAt),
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

// expireJob can be called by anyone once expiryTime has passed.
// Used by the printer-agent so shopkeepers can clean up stale assigned jobs
// (they cannot cancel — only the job owner can — but they can mark expired ones).
async function expireJob(jobId) {
  const tx = await printJobContract.expireJob(jobId);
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
  if (registryContract) {
    try {
      if (_shopRegisteredListener)   registryContract.off(registryContract.filters.ShopRegistered(),   _shopRegisteredListener);
      if (_shopDeregisteredListener) registryContract.off(registryContract.filters.ShopDeregistered(), _shopDeregisteredListener);
    } catch (_) { /* best effort */ }
  }
  provider = null;
  signer = null;
  printJobContract = null;
  registryContract = null;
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
  expireJob,
  verifyShop,
  onShopAuthChange,
  onJobAssigned,
  cleanup,
};
