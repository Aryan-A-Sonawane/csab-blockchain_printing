'use strict';

const crypto = require('crypto');
const sss = require('shamirs-secret-sharing');

const IV_LENGTH  = 12;   // AES-GCM standard IV  (matches browser Web Crypto API)
const TAG_LENGTH = 16;   // AES-GCM auth-tag appended by Web Crypto API

/**
 * Reconstructs the AES-256 key from Shamir secret shares stored on-chain.
 *
 * @param {Buffer[]} fragments  Array of share buffers returned by getKeyFragments().
 * @returns {Buffer}            The 32-byte AES-256 key.
 */
function combineFragments(fragments) {
  if (!Array.isArray(fragments) || fragments.length === 0) {
    throw new Error('No key fragments provided');
  }
  const combined = sss.combine(fragments);
  if (combined.length !== 32) {
    throw new Error(`Key length mismatch: expected 32 bytes, got ${combined.length}`);
  }
  return combined;
}

/**
 * Decrypts a file that was encrypted in the browser via the Web Crypto API
 * (AES-256-GCM, 256-bit key, 12-byte IV, 16-byte auth tag).
 *
 * Binary layout on IPFS:
 *   [IV: 12 bytes] [ciphertext: N bytes] [auth-tag: 16 bytes]
 *
 * @param {Buffer} encryptedBuffer  Raw bytes fetched from IPFS.
 * @param {Buffer} rawKey           The 32-byte AES key (output of combineFragments).
 * @returns {Buffer}                Plaintext bytes ready to print.
 */
function decryptFile(encryptedBuffer, rawKey) {
  const minLen = IV_LENGTH + TAG_LENGTH + 1;
  if (encryptedBuffer.length < minLen) {
    throw new Error(
      `Encrypted buffer too short (${encryptedBuffer.length} bytes); ` +
      `expected at least ${minLen}`
    );
  }

  const iv      = encryptedBuffer.subarray(0, IV_LENGTH);
  const tag     = encryptedBuffer.subarray(encryptedBuffer.length - TAG_LENGTH);
  const payload = encryptedBuffer.subarray(IV_LENGTH, encryptedBuffer.length - TAG_LENGTH);

  const decipher = crypto.createDecipheriv('aes-256-gcm', rawKey, iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(payload), decipher.final()]);
}

module.exports = { combineFragments, decryptFile };
