'use strict';

require('dotenv').config();

const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');

// ── Register Protocol ────────────────────────────────────────────────────────
const PROTOCOL_NAME = 'secureprint';
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL_NAME, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL_NAME);
}

const blockchainService = require('./src/blockchainService');
const ipfsService       = require('./src/ipfsService');
const cryptoService     = require('./src/cryptoService');
const printService      = require('./src/printService');

// ── Helpers ──────────────────────────────────────────────────────────────────
let mainWindow = null;
let pendingDeepLink = null;

// Cached shop-auth state. Updated on boot and whenever the registry emits
// ShopRegistered / ShopDeregistered for our wallet. Sensitive job operations
// re-check `currentAuth.ok` before executing — even if the renderer is
// compromised, an unregistered wallet can never claim or print.
let currentAuth = { ok: false, address: null, shop: null, error: null };

const REGISTER_URL = process.env.APP_URL
  ? `${process.env.APP_URL.replace(/\/+$/, '')}/shop/register`
  : 'http://localhost:3000/shop/register';

function sendLog(type, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log', {
      type,
      message,
      timestamp: new Date().toISOString(),
    });
  }
}

function sendJobUpdate(job) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('job-update', job);
  }
}

function sendAuthStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('auth-status', currentAuth);
  }
}

/**
 * Re-runs `verifyShop()` and updates the cached auth state. Called on boot
 * and whenever the registry emits an event for our wallet.
 */
async function refreshAuth() {
  let address = null;
  try { address = blockchainService.getAddress(); } catch (_) {}

  let result;
  try {
    result = await blockchainService.verifyShop();
  } catch (err) {
    result = { ok: false, error: err.message };
  }

  currentAuth = {
    ok:          !!result.ok,
    address,
    shop:        result.shop || null,
    error:       result.error || null,
    registerUrl: REGISTER_URL,
  };
  sendAuthStatus();
  return currentAuth;
}

function handleDeepLink(url) {
  sendLog('info', `Deep link received: ${url}`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('deep-link', url);
  } else {
    pendingDeepLink = url;
  }
}

// Ensure single instance for protocol matching
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    // Command line on Windows/Linux will contain the deep link URL as the last arg
    const url = commandLine.find(arg => arg.startsWith(`${PROTOCOL_NAME}://`));
    if (url) handleDeepLink(url);
  });
}

// macOS open-url event
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

// ── Window ───────────────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width:     1100,
    height:    720,
    minWidth:  800,
    minHeight: 560,
    backgroundColor: '#0a0a0f',
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── IPC: status ──────────────────────────────────────────────────────────────
ipcMain.handle('get-status', async () => {
  try {
    const address = blockchainService.getAddress();
    const network = await blockchainService.getNetwork();
    return { ok: true, address, network };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── IPC: auth ────────────────────────────────────────────────────────────────
// Returns the cached auth status. The renderer calls this on boot and
// whenever the user clicks "Re-check" in the auth banner.
ipcMain.handle('get-auth-status', async () => {
  return currentAuth;
});

ipcMain.handle('refresh-auth', async () => {
  return await refreshAuth();
});

// ── IPC: jobs ────────────────────────────────────────────────────────────────
ipcMain.handle('refresh-jobs', async () => {
  try {
    const address = blockchainService.getAddress();
    const jobs    = await blockchainService.getAssignedJobs(address);
    return { ok: true, jobs };
  } catch (err) {
    sendLog('error', `refresh-jobs: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── IPC: list physical printers ──────────────────────────────────────────────
// Returns only real printers — virtual ones (Print to PDF, XPS, OneNote, Fax)
// are stripped so the operator literally cannot select a "save to disk" target.
ipcMain.handle('list-printers', async () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { ok: false, error: 'No window — agent not ready.' };
    }
    const printers = await printService.listPhysicalPrinters(mainWindow.webContents);
    return { ok: true, printers };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── IPC: claim → decrypt → silent-print ──────────────────────────────────────
ipcMain.handle('claim-and-print', async (_event, payload) => {
  // Backwards-compat: older renderers passed jobId as a string.
  const jobId        = (payload && typeof payload === 'object') ? payload.jobId        : payload;
  const deviceName   = (payload && typeof payload === 'object') ? payload.deviceName   : null;
  const printOptions = (payload && typeof payload === 'object') ? payload.printOptions : null;

  // Defence in depth: re-verify shop authentication on every job rather than
  // trusting the renderer's UI state. If a process or extension somehow
  // triggered claim-and-print without going through our buttons, the on-chain
  // check still rejects it.
  const auth = await refreshAuth();
  if (!auth.ok) {
    const msg = auth.error || 'Shop is not registered on-chain. Cannot accept jobs.';
    sendLog('error', msg);
    return { ok: false, error: msg };
  }

  if (!deviceName) {
    const msg = 'No printer selected. Choose a physical printer in SecurePrint before printing.';
    sendLog('error', msg);
    return { ok: false, error: msg };
  }

  const bigId = BigInt(jobId);
  try {
    // 1. Claim job on chain
    sendLog('info', `Claiming job #${jobId}…`);
    await blockchainService.claimJob(bigId);
    sendLog('success', `Job #${jobId} claimed. Fetching key fragments…`);

    // 2. Retrieve key fragments (only accessible now that job is CLAIMED)
    const fragments = await blockchainService.getKeyFragments(bigId);
    sendLog('info', `Retrieved ${fragments.length} key fragment(s) from chain.`);

    // 3. Fetch encrypted blob from IPFS
    const job = await blockchainService.getJob(bigId);
    sendLog('info', `Fetching encrypted file from IPFS (CID: ${job.ipfsCID})…`);
    const encryptedBuffer = await ipfsService.fetchEncryptedFile(job.ipfsCID);
    sendLog('info', `Downloaded ${encryptedBuffer.length} bytes from IPFS.`);

    // 4. Reconstruct AES key via Shamir secret sharing
    const rawKey = cryptoService.combineFragments(fragments);
    sendLog('info', 'AES key reconstructed from Shamir shares.');

    // 5. Decrypt
    const plaintext = cryptoService.decryptFile(encryptedBuffer, rawKey);
    sendLog('success', `Decrypted ${plaintext.length} bytes. Sending to printer "${deviceName}"…`);

    // 6. Silent-print to the chosen physical printer with the operator's options.
    //    `silent: true` and `deviceName` are re-forced inside printService, so
    //    even a malformed printOptions object can't reopen the system dialog.
    const result = await printService.printDocument(plaintext, deviceName, printOptions);
    if (result === 'printed') {
      const summary = printOptions
        ? ` (${printOptions.copies || 1}× ${printOptions.color ? 'colour' : 'B&W'}, ${printOptions.landscape ? 'landscape' : 'portrait'}, ${printOptions.pageSize || 'A4'}, ${printOptions.duplexMode || 'simplex'})`
        : '';
      sendLog('success', `Sent to printer "${deviceName}"${summary}. Click "Mark as Printed" once it comes out.`);
    } else if (result === 'print-cancelled') {
      sendLog('warning', 'Printer cancelled the job.');
    } else {
      sendLog('info', `Result: ${result}`);
    }

    // Return updated job (now CLAIMED)
    const updatedJob = await blockchainService.getJob(bigId);
    return { ok: true, job: updatedJob };
  } catch (err) {
    sendLog('error', `claim-and-print #${jobId}: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── IPC: mark complete ────────────────────────────────────────────────────────
ipcMain.handle('complete-job', async (_event, jobId) => {
  // Auth gate — same pattern as claim-and-print. The smart contract enforces
  // that only the assigned printer can call completePrint, but we add this
  // belt-and-braces check so a deregistered shop can't ghost-finalise jobs.
  const auth = await refreshAuth();
  if (!auth.ok) {
    return { ok: false, error: auth.error || 'Shop is not registered on-chain.' };
  }
  const bigId = BigInt(jobId);
  try {
    await blockchainService.completePrint(bigId);
    sendLog('success', `Job #${jobId} marked COMPLETED on chain. Key material destroyed.`);
    const updatedJob = await blockchainService.getJob(bigId);
    return { ok: true, job: updatedJob };
  } catch (err) {
    sendLog('error', `complete-job #${jobId}: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── IPC: cancel ───────────────────────────────────────────────────────────────
// NOTE: cancelJob is owner-only on the contract. The printer-agent should not
// expose this — only the job owner (customer in the web app) can cancel.
// Kept here in case a future role can call it; the renderer no longer uses it.
ipcMain.handle('cancel-job', async (_event, jobId) => {
  const bigId = BigInt(jobId);
  try {
    await blockchainService.cancelJob(bigId);
    sendLog('warning', `Job #${jobId} CANCELLED on chain.`);
    const updatedJob = await blockchainService.getJob(bigId);
    return { ok: true, job: updatedJob };
  } catch (err) {
    sendLog('error', `cancel-job #${jobId}: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── IPC: expire ──────────────────────────────────────────────────────────────
// Anyone can call expireJob() once the deadline passes. Lets the shopkeeper
// clean up stale assigned jobs that were never completed.
ipcMain.handle('expire-job', async (_event, jobId) => {
  const bigId = BigInt(jobId);
  try {
    await blockchainService.expireJob(bigId);
    sendLog('warning', `Job #${jobId} EXPIRED on chain. Key material destroyed.`);
    const updatedJob = await blockchainService.getJob(bigId);
    return { ok: true, job: updatedJob };
  } catch (err) {
    sendLog('error', `expire-job #${jobId}: ${err.message}`);
    return { ok: false, error: err.message };
  }
});

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  // Initialise blockchain BEFORE creating window so IPC handlers work immediately.
  // If init fails we still show the window but with a 'Connection failed' status.
  let initError = null;
  try {
    await blockchainService.init();
  } catch (err) {
    initError = err.message;
  }

  createWindow();

  mainWindow.webContents.once('did-finish-load', async () => {
    if (initError) {
      sendLog('error', `Initialisation failed: ${initError} — check your .env file.`);
      return;
    }
    const address = blockchainService.getAddress();
    const network = await blockchainService.getNetwork();
    sendLog('success', `Agent ready. Wallet: ${address} on ${network.name || `chain ${network.chainId}`}`);

    // Verify the wallet is a registered shop. If not, the renderer's auth
    // banner will surface the registration link and every job action stays
    // disabled until the operator completes registration in the web app.
    const auth = await refreshAuth();
    if (auth.ok) {
      sendLog('success', `Authenticated as "${auth.shop.name}" — ${auth.shop.location}`);
    } else {
      sendLog('error', auth.error || 'Shop authentication failed.');
      sendLog('info',  `Register this wallet at: ${REGISTER_URL}`);
    }

    // Live-refresh auth whenever the registry changes for our wallet.
    blockchainService.onShopAuthChange(async (kind) => {
      if (kind === 'registered') {
        sendLog('success', 'Shop registered on-chain — agent is now active.');
      } else if (kind === 'deregistered') {
        sendLog('warning', 'Shop deregistered on-chain — agent has stopped accepting jobs.');
      }
      await refreshAuth();
    });

    // Subscribe to new jobs assigned to this printer
    blockchainService.onJobAssigned(address, async (jobId) => {
      sendLog('info', `New job #${jobId.toString()} assigned to this printer.`);
      try {
        const job = await blockchainService.getJob(jobId);
        sendJobUpdate(job);
      } catch (err) {
        sendLog('error', `Could not load new job #${jobId}: ${err.message}`);
      }
    });

    // Send any pending deep link that happened before window loaded
    if (pendingDeepLink) {
      mainWindow.webContents.send('deep-link', pendingDeepLink);
      pendingDeepLink = null;
    }
  });
});

app.on('window-all-closed', () => {
  blockchainService.cleanup();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
