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

// ── Virtual-printer detection ────────────────────────────────────────────────
// "Print to PDF / XPS / OneNote / Fax" all dump the rendered output to disk
// instead of paper. If the operator can pick one of these from the system print
// dialog they bypass our entire security model. We hide them from the picker
// AND refuse to silent-print to any of them.
//
// Best-effort regex covers Windows, macOS and common Linux drivers. If a hostile
// operator installs a virtual printer with an innocent name (e.g. "Office") this
// won't catch it — but in that scenario the threat is the operator themselves.
const VIRTUAL_PRINTER_PATTERNS = [
  /pdf/i,
  /xps/i,
  /onenote/i,
  /\bfax\b/i,
  /microsoft print/i,
  /save as/i,
  /docu(ment)?\s*writer/i,
  /image\s*writer/i,
  /cute\s*writer/i,
  /primo/i,
  /nitro/i,
  /pdfcreator/i,
  /to file/i,
];

function isVirtualPrinter(printer) {
  const haystack = `${printer.name || ''} ${printer.displayName || ''} ${printer.description || ''}`;
  return VIRTUAL_PRINTER_PATTERNS.some((re) => re.test(haystack));
}

/**
 * Returns the list of physical printers visible to this Electron instance,
 * with virtual "Print to PDF" / "XPS" / "OneNote" / "Fax" entries filtered out.
 *
 * @param {Electron.WebContents} webContents  Any active webContents reference.
 * @returns {Promise<{name:string, displayName:string, isDefault:boolean, status:number}[]>}
 */
async function listPhysicalPrinters(webContents) {
  if (!webContents || typeof webContents.getPrintersAsync !== 'function') {
    throw new Error('Electron webContents.getPrintersAsync not available');
  }
  const all = await webContents.getPrintersAsync();
  return all
    .filter((p) => !isVirtualPrinter(p))
    .map((p) => ({
      name:        p.name,
      displayName: p.displayName || p.name,
      description: p.description || '',
      isDefault:   !!p.isDefault,
      status:      typeof p.status === 'number' ? p.status : 0,
    }));
}

// ── Print-option whitelist ───────────────────────────────────────────────────
// We accept exactly the fields that map to webContents.print() options, after
// validation. Anything not on this list is dropped — and `silent: true` plus
// `deviceName` are always overwritten with our forced values, so a malicious
// renderer cannot smuggle in `silent: false` to re-open the system dialog.
const ALLOWED_PAGE_SIZES   = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'];
const ALLOWED_DUPLEX_MODES = ['simplex', 'shortEdge', 'longEdge'];
const ALLOWED_PAGES_PER_SHEET = [1, 2, 4, 6, 9, 16];

function parsePageRanges(text) {
  // "1-5, 8, 10-12" → [{from:1,to:5},{from:8,to:8},{from:10,to:12}]
  // Empty or unparseable input → undefined (Electron prints all pages).
  if (typeof text !== 'string' || !text.trim()) return undefined;
  const ranges = [];
  for (const segment of text.split(',')) {
    const part = segment.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) return undefined; // bad input → ignore the whole field
    const from = parseInt(m[1], 10);
    const to   = m[2] ? parseInt(m[2], 10) : from;
    if (!isFinite(from) || !isFinite(to) || from < 1 || to < from) return undefined;
    ranges.push({ from, to });
  }
  return ranges.length ? ranges : undefined;
}

function sanitisePrintOptions(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  return {
    copies:        Math.max(1, Math.min(100, Number(o.copies) || 1)),
    color:         o.color === true,            // strict bool
    landscape:     o.landscape === true,
    pageSize:      ALLOWED_PAGE_SIZES.includes(o.pageSize) ? o.pageSize : 'A4',
    duplexMode:    ALLOWED_DUPLEX_MODES.includes(o.duplexMode) ? o.duplexMode : 'simplex',
    pagesPerSheet: ALLOWED_PAGES_PER_SHEET.includes(Number(o.pagesPerSheet)) ? Number(o.pagesPerSheet) : 1,
    pageRanges:    parsePageRanges(o.pageRangesText),
    collate:       o.collate !== false,         // default true
  };
}

// ── PDF: silent-print inside a sandboxed Electron window ─────────────────────
/**
 * Loads the PDF as a data: URL in a locked-down BrowserWindow and silent-prints
 * it directly to the named physical printer. The system print dialog never
 * appears, so the operator cannot redirect the output to "Print to PDF",
 * "Save as PDF", an XPS writer, OneNote, or a fax driver.
 *
 * The operator CAN customise the print job (color, orientation, paper size,
 * duplex, copies, page range, pages-per-sheet) via our own in-app dialog —
 * those values are passed in `userOptions`, sanitised, then merged with the
 * forced security flags so the user can't override `silent` or `deviceName`.
 *
 * Security properties:
 *  - silent: true        → no print dialog, no destination chooser
 *  - deviceName forced   → output goes to a real printer we vetted
 *  - virtual-printer ban → we refuse to print if the chosen device looks virtual
 *  - devTools disabled   → operator cannot inspect/extract the data: URL
 *  - setMenu(null)       → no File → Save menu entry
 *  - will-download blocked → defence in depth
 *  - window destroyed    → plaintext freed from memory after spool
 *
 * @param {Buffer} pdfBuffer  Decrypted PDF bytes.
 * @param {string} deviceName  Physical printer device name (from listPhysicalPrinters).
 * @param {object} [userOptions]  Sanitised print options from the renderer.
 */
function printPdfInElectron(pdfBuffer, deviceName, userOptions = {}) {
  return new Promise((resolve, reject) => {
    const { BrowserWindow } = require('electron');

    if (!deviceName || typeof deviceName !== 'string') {
      return reject(new Error('No printer selected. Choose a physical printer in the agent first.'));
    }

    const win = new BrowserWindow({
      width:  900,
      height: 700,
      show:   false,            // never visible — operator can't right-click → save
      title:  'SecurePrint – Print Document',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration:  false,
        devTools:         false,
        sandbox:          true,
      },
    });

    win.setMenu(null);

    // Defence in depth: cancel any download the PDF viewer might initiate.
    win.webContents.session.on('will-download', (event, item) => {
      item.cancel();
    });

    // Hard-block navigation away from the data: URL — prevents tricks like
    // dragging the PDF to an external URL that could exfiltrate the bytes.
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    const base64 = pdfBuffer.toString('base64');
    win.loadURL(`data:application/pdf;base64,${base64}`);

    win.webContents.once('did-finish-load', async () => {
      // Re-verify the selected device is physical right before we hand off the
      // bytes — guards against the printer list being tampered with between
      // selection and print.
      let physical;
      try {
        physical = await listPhysicalPrinters(win.webContents);
      } catch (err) {
        win.destroy();
        return reject(err);
      }
      const target = physical.find((p) => p.name === deviceName);
      if (!target) {
        win.destroy();
        return reject(new Error(
          `Printer "${deviceName}" is not a known physical printer. ` +
          `Re-select a printer in SecurePrint.`
        ));
      }

      // Build the final options. User preferences first, security forces last
      // so they ALWAYS win — even if a compromised renderer sent silent:false
      // or pointed deviceName at a virtual printer, the spread order overwrites
      // those fields and the bytes still go to the vetted physical device.
      const safeUser = sanitisePrintOptions(userOptions);
      const printOptions = {
        printBackground: true,
        copies:          safeUser.copies,
        color:           safeUser.color,
        landscape:       safeUser.landscape,
        pageSize:        safeUser.pageSize,
        duplexMode:      safeUser.duplexMode,
        pagesPerSheet:   safeUser.pagesPerSheet,
        collate:         safeUser.collate,
        // pageRanges is only set when the user supplied a valid value;
        // omitting it means "all pages" to Electron.
        ...(safeUser.pageRanges ? { pageRanges: safeUser.pageRanges } : {}),

        // ── FORCED security flags — must come last so spread can't override ──
        silent:     true,         // CRITICAL: no system print dialog
        deviceName: target.name,  // forced — operator can't change destination
      };

      win.webContents.print(printOptions, (success, errorType) => {
        win.destroy();
        if (success) {
          resolve('printed');
        } else if (errorType === 'cancelled') {
          resolve('print-cancelled');
        } else {
          reject(new Error(`Print failed: ${errorType || 'unknown'}`));
        }
      });
    });

    win.on('closed', () => resolve('window-closed'));
  });
}

// ── Print ────────────────────────────────────────────────────────────────────
/**
 * Renders and silent-prints a decrypted document to a chosen physical printer.
 *
 * For PDFs: the bytes are loaded into an off-screen, sandboxed Electron window
 * and sent straight to the printer. No file is ever written; no system print
 * dialog is shown; the operator cannot redirect output to a virtual "PDF
 * writer".
 *
 * For non-PDFs: we currently have no safe in-memory path that reaches a
 * specific device — we'd have to write a temp file and hand it to the OS, which
 * defeats the model. We refuse instead, so callers get a clear failure rather
 * than a silent leak.
 *
 * @param {Buffer} plaintext  Decrypted document bytes.
 * @param {string} deviceName  Name of the physical printer to use.
 */
async function printDocument(plaintext, deviceName, userOptions) {
  const ext = detectExtension(plaintext);

  if (ext === '.pdf') {
    return printPdfInElectron(plaintext, deviceName, userOptions);
  }

  throw new Error(
    `SecurePrint only supports PDF documents in secure mode (got ${ext}). ` +
    `Other formats would require a temp file on disk, which violates the security model.`
  );
}

module.exports = {
  printDocument,
  listPhysicalPrinters,
  isVirtualPrinter,
  sanitisePrintOptions,
  detectExtension,
  secureDelete,
};

// ── Secure deletion (kept for future use) ────────────────────────────────────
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
