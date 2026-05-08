'use strict';

const axios = require('axios');

/**
 * Fetches an encrypted file from IPFS.
 *
 * Tries the configured primary gateway first, then falls back to two public
 * gateways so the agent keeps working even if Pinata is unavailable.
 *
 * @param {string} cid   IPFS CID of the encrypted blob.
 * @returns {Promise<Buffer>}
 */
async function fetchEncryptedFile(cid) {
  if (!cid || typeof cid !== 'string' || cid.trim().length === 0) {
    throw new Error('Invalid CID');
  }

  // Build gateway list: configured primary + public fallbacks (deduplicated)
  const primary = (process.env.IPFS_GATEWAY_URL || '').replace(/\/$/, '');
  const gateways = [
    primary || 'https://scarlet-managing-baboon-997.mypinata.cloud/ipfs',
    'https://cloudflare-ipfs.com/ipfs',
    'https://ipfs.io/ipfs',
  ].filter((g, i, arr) => g && arr.indexOf(g) === i);

  let lastError;
  for (const gateway of gateways) {
    try {
      const url = `${gateway}/${cid.trim()}`;
      const headers = { Accept: 'application/octet-stream' };
      // Use JWT for the primary (Pinata) gateway if available
      const jwt = process.env.JWT || process.env.PINATA_JWT;
      if (jwt && gateway.includes('pinata')) {
        headers['Authorization'] = `Bearer ${jwt}`;
      }
      const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 30_000,
        headers,
      });
      return Buffer.from(response.data);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Failed to fetch CID ${cid} from all gateways: ${lastError.message}`);
}

module.exports = { fetchEncryptedFile };
