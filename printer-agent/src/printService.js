'use strict';

const path = require('path');
const fs   = require('fs');
const os   = require('os');
const { shell } = require('electron');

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
/**
 * Overwrites the file with zeros before unlinking it.
 * Best-effort – doesn't account for filesystem journaling or SSD wear-levelling.
 */
function secureDelete(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const fd   = fs.openSync(filePath, 'r+');
    const CHUNK = 64 * 1024; // 64 KB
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

// ── Print ────────────────────────────────────────────────────────────────────
/**
 * Writes the decrypted document to a temporary file (mode 0600) and opens it
 * with the OS default application so the operator can review and print.
 *
 * The temp file is scheduled for secure deletion after 60 seconds, giving
 * the application time to spool the document.
 *
 * @param {Buffer} plaintext   Decrypted document bytes.
 * @returns {Promise<string>}  Resolved path of the temp file that was opened.
 */
async function printDocument(plaintext) {
  const ext     = detectExtension(plaintext);
  const tmpName = `secureprint_${Date.now()}${ext}`;
  const tmpPath = path.join(os.tmpdir(), tmpName);

  // Write with owner-read/write only (0600)
  fs.writeFileSync(tmpPath, plaintext, { mode: 0o600 });

  const errMsg = await shell.openPath(tmpPath);
  if (errMsg) throw new Error(`OS could not open document: ${errMsg}`);

  // Schedule secure deletion after 60 s
  setTimeout(() => secureDelete(tmpPath), 60_000);

  return tmpPath;
}

module.exports = { printDocument, secureDelete, detectExtension };
