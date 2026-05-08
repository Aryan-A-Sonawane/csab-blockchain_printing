'use strict';
/**
 * setup-local.js
 *
 * Local-development helper. Prints the Hardhat account addresses and the
 * registry status of each one, so the developer knows which wallet to use
 * for the customer side and which wallet to register as a shop.
 *
 * IMPORTANT — production-ready behaviour:
 *   This script no longer auto-registers a hard-coded "Local Dev Print Shop".
 *   That shortcut polluted the on-chain state with placeholder data and made
 *   the customer flow look like a demo. Real shops MUST register themselves
 *   through the web UI at /shop/register so they choose their own name and
 *   location, and the agent verifies the resulting on-chain entry.
 *
 * Run: npx hardhat run scripts/setup-local.js --network localhost
 */

require('dotenv').config();
const hre = require('hardhat');

async function main() {
  const signers = await hre.ethers.getSigners();
  const [deployer, account1, account2] = signers;

  const registryAddress = process.env.PRINT_REGISTRY_ADDRESS;
  if (!registryAddress) {
    throw new Error(
      'PRINT_REGISTRY_ADDRESS not set in .env — run scripts/deploy.js first.'
    );
  }

  const registry = await hre.ethers.getContractAt('PrintRegistry', registryAddress, deployer);

  async function describe(label, signer) {
    if (!signer) return;
    const addr = signer.address;
    let registered = false;
    let shopName = '';
    try {
      registered = await registry.isRegistered(addr);
      if (registered) {
        const shop = await registry.getShop(addr);
        shopName = shop.name;
      }
    } catch (_) { /* registry not deployed or unreachable */ }
    const status = registered
      ? `registered as "${shopName}"`
      : 'not registered';
    console.log(`  ${label.padEnd(28)} ${addr}  [${status}]`);
  }

  console.log('\n─────────────────────────────────────────');
  console.log('  SecurePrint – Local Dev Setup');
  console.log('─────────────────────────────────────────');
  console.log(`  Network          : ${(await hre.ethers.provider.getNetwork()).name}`);
  console.log(`  PrintRegistry    : ${registryAddress}`);
  console.log(`  PrintJob         : ${process.env.PRINT_JOB_ADDRESS || '(not set in .env)'}`);
  console.log('');
  console.log('  Available accounts');
  console.log('  ──────────────────');
  await describe('Account #0 (deployer)',  deployer);
  await describe('Account #1',             account1);
  await describe('Account #2',             account2);

  console.log('\n  Next steps');
  console.log('  ──────────');
  console.log('  1. Start the frontend: cd frontend && npm run dev');
  console.log('  2. In MetaMask: import the wallet you want to use as a SHOP');
  console.log('     (typically Account #1; never Account #0 — that\'s the deployer).');
  console.log('  3. Open http://localhost:3000/shop/register and complete on-chain');
  console.log('     registration with your real shop name + location.');
  console.log('  4. Put that shop\'s private key in printer-agent/.env as');
  console.log('     PRINTER_PRIVATE_KEY, then start the agent: cd printer-agent && npm start');
  console.log('  5. The agent will verify against PrintRegistry on boot — if the');
  console.log('     wallet is unregistered, it refuses to accept jobs.');
  console.log('─────────────────────────────────────────\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
