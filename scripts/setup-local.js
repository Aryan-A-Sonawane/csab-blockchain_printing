'use strict';
/**
 * setup-local.js
 *
 * One-time script for local development:
 *  1. Registers Hardhat account #1 as a print shop in PrintRegistry
 *  2. Prints out both account addresses for reference
 *
 * Run: npx hardhat run scripts/setup-local.js --network localhost
 */

require('dotenv').config();
const hre = require('hardhat');

async function main() {
  const [deployer, printerAccount] = await hre.ethers.getSigners();

  const registryAddress = process.env.PRINT_REGISTRY_ADDRESS;
  if (!registryAddress) throw new Error('PRINT_REGISTRY_ADDRESS not set in .env');

  // Read-only reference for checks (uses deployer)
  const registryRead = await hre.ethers.getContractAt('PrintRegistry', registryAddress, deployer);

  console.log('\n─────────────────────────────────────────');
  console.log('  SecurePrint – Local Dev Setup');
  console.log('─────────────────────────────────────────');
  console.log(`  Deployer (owner)   : ${deployer.address}`);
  console.log(`  Printer  (account#1): ${printerAccount.address}`);

  const already = await registryRead.isRegistered(printerAccount.address);
  if (already) {
    console.log('\n  ✓ Printer already registered — nothing to do.');
  } else {
    // IMPORTANT: connect with printerAccount so msg.sender == printerAccount
    const registryAsPrinter = await hre.ethers.getContractAt('PrintRegistry', registryAddress, printerAccount);
    const tx = await registryAsPrinter.registerShop(
      'Local Dev Print Shop',
      '123 Test Street, Hardhat City'
    );
    await tx.wait();
    console.log('\n  ✓ Printer registered in PrintRegistry!');
  }

  console.log('\n  Ready to use:');
  console.log(`  • Open http://localhost:3000 in your browser`);
  console.log(`  • Connect MetaMask to http://localhost:8545 (chainId 31337)`);
  console.log(`  • Import account #0 (deployer) to MetaMask as the document owner`);
  console.log(`  • Printer wallet: ${printerAccount.address}`);
  console.log('─────────────────────────────────────────\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
