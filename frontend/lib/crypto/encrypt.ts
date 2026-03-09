/**
 * encrypt.ts
 *
 * AES-256-GCM encryption entirely in the browser using the Web Crypto API.
 * The plaintext never leaves the client — the CryptoKey is ephemeral and
 * exported only as a raw 32-byte buffer for Shamir splitting.
 *
 * Security notes:
 *  - A fresh random IV (12 bytes) is generated for every encryption.
 *  - The IV is prepended to the ciphertext so the decryptor can recover it.
 *  - GCM mode provides authenticated encryption — any tampering is detected.
 */

const ALGORITHM = "AES-GCM";
const KEY_LENGTH = 256; // bits
const IV_LENGTH = 12; // bytes — GCM recommended

export interface EncryptResult {
  /** IV (12 bytes) prepended to ciphertext, packed as a single Uint8Array */
  ciphertext: Uint8Array;
  /** Raw 32-byte AES key — pass to shamirSplit() */
  rawKey: Uint8Array;
}

/**
 * Encrypt a file's bytes with AES-256-GCM.
 * @param plaintext  Raw bytes of the file to encrypt.
 * @returns          Ciphertext (IV + encrypted data) and the raw AES key.
 */
export async function encryptFile(plaintext: Uint8Array<ArrayBuffer>): Promise<EncryptResult> {
  const key = await crypto.subtle.generateKey(
    { name: ALGORITHM, length: KEY_LENGTH },
    true,
    ["encrypt", "decrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    key,
    plaintext.buffer as ArrayBuffer
  );

  const ciphertext = new Uint8Array(IV_LENGTH + encryptedBuffer.byteLength);
  ciphertext.set(iv, 0);
  ciphertext.set(new Uint8Array(encryptedBuffer), IV_LENGTH);

  const rawKeyBuffer = await crypto.subtle.exportKey("raw", key);
  const rawKey = new Uint8Array(rawKeyBuffer);

  return { ciphertext, rawKey };
}

/**
 * Decrypt ciphertext (IV + encrypted data) using a raw AES-256-GCM key.
 * Used by the printer agent's browser-side decryption flow.
 *
 * @param ciphertext  Packed IV + ciphertext as returned by encryptFile().
 * @param rawKey      32-byte AES key reconstructed from Shamir shares.
 * @returns           Original plaintext bytes.
 */
export async function decryptFile(
  ciphertext: Uint8Array<ArrayBuffer>,
  rawKey: Uint8Array<ArrayBuffer>
): Promise<Uint8Array> {
  const iv = ciphertext.slice(0, IV_LENGTH);
  const data = ciphertext.slice(IV_LENGTH);

  const key = await crypto.subtle.importKey(
    "raw",
    rawKey.buffer as ArrayBuffer,
    { name: ALGORITHM },
    false,
    ["decrypt"]
  );

  const plainBuffer = await crypto.subtle.decrypt({ name: ALGORITHM, iv }, key, data.buffer as ArrayBuffer);
  return new Uint8Array(plainBuffer);
}
