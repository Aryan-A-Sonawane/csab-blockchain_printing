/**
 * shamir.ts
 *
 * Thin wrapper around the `shamirs-secret-sharing` library.
 *
 * The AES-256-GCM raw key (32 bytes) is split into N shares where any K
 * shares are sufficient to reconstruct the original key (K-of-N scheme).
 *
 * Each share is a Uint8Array that gets RSA-encrypted with the printer's
 * public key before being stored on-chain — ensuring no single party
 * can reconstruct the key without the printer's private key AND the
 * threshold number of shares.
 *
 * For MVP: RSA encryption of each share is stubbed — replace with
 * the printer's actual RSA-OAEP public key in production.
 */

import sss from "shamirs-secret-sharing";

export interface ShamirSplitResult {
  shares: Uint8Array[];
  threshold: number;
  total: number;
}

/**
 * Split a secret (the AES key) into N shares, requiring K to reconstruct.
 *
 * @param secret     The raw bytes to split (e.g., 32-byte AES key).
 * @param total      Total number of shares to generate (2–10).
 * @param threshold  Minimum shares needed to reconstruct (2–total).
 * @returns          Array of share Uint8Arrays + metadata.
 */
export function shamirSplit(
  secret: Uint8Array,
  total: number = 3,
  threshold: number = 2
): ShamirSplitResult {
  if (total < 2 || total > 10) throw new Error("total must be between 2 and 10");
  if (threshold < 2 || threshold > total) throw new Error("threshold must be between 2 and total");

  const shares: Buffer[] = sss.split(Buffer.from(secret), { shares: total, threshold });
  return {
    shares: shares.map((s) => new Uint8Array(s)),
    threshold,
    total,
  };
}

/**
 * Reconstruct the original secret from K or more shares.
 *
 * @param shares  Array of share Uint8Arrays (must be >= threshold count).
 * @returns       Reconstructed secret as a Uint8Array.
 */
export function shamirCombine(shares: Uint8Array[]): Uint8Array {
  const buffers = shares.map((s) => Buffer.from(s));
  const combined: Buffer = sss.combine(buffers);
  return new Uint8Array(combined);
}
