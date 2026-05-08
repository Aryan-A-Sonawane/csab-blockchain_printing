'use strict';

require('dotenv').config();

const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');

const blockchainService = require('./src/blockchainService');
const ipfsService       = require('./src/ipfsService');
const cryptoService     = require('./src/cryptoService');
const printService      = require('./src/printService');

// ── Helpers ──────────────────────────────────────────────────────────────────
let mainWindow = null;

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

// ── IPC: claim → decrypt → print ─────────────────────────────────────────────
ipcMain.handle('claim-and-print', async (_event, jobId) => {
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
    sendLog('success', `Decrypted ${plaintext.length} bytes. Opening print dialog…`);

    // 6. Open system print dialog (PDF: in-memory Electron window; other: temp file)
    const result = await printService.printDocument(plaintext);
    sendLog('success', 'Print dialog opened. Click Print in the dialog, then click "Mark as Printed".');
    sendLog('info', `Result: ${result}`);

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
  });
});

app.on('window-all-closed', () => {
  blockchainService.cleanup();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
