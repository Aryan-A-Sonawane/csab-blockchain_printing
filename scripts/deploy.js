const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();

  console.log("─────────────────────────────────────────");
  console.log("  SecurePrint Contract Deployment");
  console.log("─────────────────────────────────────────");
  console.log(`  Network   : ${network.name} (chainId: ${network.chainId})`);
  console.log(`  Deployer  : ${deployer.address}`);
  console.log(
    `  Balance   : ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} ETH`
  );
  console.log("─────────────────────────────────────────\n");

  // 1. Deploy PrintRegistry
  console.log("Deploying PrintRegistry...");
  const PrintRegistry = await ethers.getContractFactory("PrintRegistry");
  const registry = await PrintRegistry.deploy();
  await registry.waitForDeployment();
  const registryAddress = await registry.getAddress();
  console.log(`  ✓ PrintRegistry deployed → ${registryAddress}\n`);

  // 2. Deploy PrintJob (depends on registry address)
  console.log("Deploying PrintJob...");
  const PrintJob = await ethers.getContractFactory("PrintJob");
  const printJob = await PrintJob.deploy(registryAddress);
  await printJob.waitForDeployment();
  const printJobAddress = await printJob.getAddress();
  console.log(`  ✓ PrintJob deployed      → ${printJobAddress}\n`);

  console.log("─────────────────────────────────────────");
  console.log("  Deployment complete. Add these to .env:");
  console.log(`  REGISTRY_CONTRACT_ADDRESS=${registryAddress}`);
  console.log(`  PRINTJOB_CONTRACT_ADDRESS=${printJobAddress}`);
  console.log("─────────────────────────────────────────");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
