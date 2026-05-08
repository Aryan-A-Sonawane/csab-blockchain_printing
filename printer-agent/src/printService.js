'use strict';

const path = require('path');
const fs   = require('fs');
const os   = require('os');

// ── File-type detection ──────────────────────────────────────────────────────
const MAGIC = [
  { ext: '.pdf',  check: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 },
  { ext: '.jpg',  check: (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF },
  { ext: '.png',  check: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 },
  { ext: '.gif',  check: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  // ZIP-based Office formats (DOCX / XLSX / PPTX)
  { ext: '.docx', check: (b) => b[0] === 0x50 && b[1] === 0x4B && b[2] === 0x03 && b[3] === 0x04 },
  { ext: '.rtf',  check: (b) => b[0] === 0x7B && b[1] === 0x5C && b[2] === 0x72 && b[3] === 0x74 },
];

function detectExtension(buffer) {
  for (const { ext, check } of MAGIC) {
    if (buffer.length >= 4 && check(buffer)) return ext;
  }
  return '.bin';
}

// ── Secure deletion ──────────────────────────────────────────────────────────
function secureDelete(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const fd   = fs.openSync(filePath, 'r+');
    const CHUNK = 64 * 1024;
    const zeros = Buffer.alloc(CHUNK);
    let written = 0;
    while (written < stat.size) {
      const n = Math.min(CHUNK, stat.size - written);
      fs.writeSync(fd, zeros, 0, n, written);
      written += n;
    }
    fs.closeSync(fd);
  } catch (_) { /* best effort */ }
  try { fs.unlinkSync(filePath); } catch (_) { /* best effort */ }
}

// ── PDF: print inside a sandboxed Electron window (document never hits disk) ─
/**
 * Loads the PDF as a data: URL in a locked-down BrowserWindow, opens the system
 * print dialog, then closes the window when done.  No file is ever written.
 *
 * Security properties:
 *  - devTools disabled  → operator cannot inspect/extract the data: URL
 *  - setMenu(null)      → no File → Save menu entry
 *  - window closes immediately after the print dialog is dismissed
 *  - plaintext only lives in renderer memory for the duration of the dialog
 */
function printPdfInElectron(pdfBuffer) {
  return new Promise((resolve, reject) => {
    const { BrowserWindow } = require('electron');

    const win = new BrowserWindow({
      width:  900,
      height: 700,
      title:  'SecurePrint – Print Document',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration:  false,
        devTools:         false,  // prevent DevTools extraction
      },
    });

    win.setMenu(null); // removes File/Edit menu → no "Save as…" shortcut

    // Block every download attempt (including the PDF viewer's own download button)
    win.webContents.session.on('will-download', (event, item) => {
      item.cancel();
    });

    const base64 = pdfBuffer.toString('base64');
    win.loadURL(`data:application/pdf;base64,${base64}`);

    win.webContents.once('did-finish-load', () => {
      win.webContents.print({ silent: false, printBackground: true }, (success, errorType) => {
        // Always close — plaintext freed from memory
        win.destroy();
        resolve(success ? 'printed' : `print-skipped:${errorType ?? 'cancelled'}`);
      });
    });

    // Operator closed window without printing
    win.on('closed', () => resolve('window-closed'));
  });
}

// ── Print ────────────────────────────────────────────────────────────────────
/**
 * For PDFs: renders in a sandboxed Electron window and sends to system print
 * dialog — document never touches the filesystem.
 *
 * For other formats: writes a 0600 temp file, opens with OS default app, then
 * securely overwrites and deletes after 30 seconds (enough for spooling).
 *
 * @param {Buffer} plaintext  Decrypted document bytes.
 */
async function printDocument(plaintext) {
  const ext = detectExtension(plaintext);

  if (ext === '.pdf') {
    return printPdfInElectron(plaintext);
  }

  // Non-PDF fallback: temp file approach
  const { shell } = require('electron');
  const tmpName = `secureprint_${Date.now()}${ext}`;
  const tmpPath = path.join(os.tmpdir(), tmpName);

  fs.writeFileSync(tmpPath, plaintext, { mode: 0o600 });

  const errMsg = await shell.openPath(tmpPath);
  if (errMsg) throw new Error(`OS could not open document: ${errMsg}`);

  // 30 s is ample time for the print spooler to read the file
  setTimeout(() => secureDelete(tmpPath), 30_000);

  return tmpPath;
}

module.exports = { printDocument, secureDelete, detectExtension };
