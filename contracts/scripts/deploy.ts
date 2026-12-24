/**
 * Deploys MockUSDC, the ChitGroup implementation and ChitFactory, then writes
 * deployments/<network>.json with every address and the deployment block (the
 * frontend starts scanning events from that block).
 *
 *   npx hardhat run scripts/deploy.ts --network localhost
 *   npx hardhat run scripts/deploy.ts --network amoy
 *
 * Re-running on a network that already has a deployment file is refused unless
 * FORCE=1, so verified addresses aren't overwritten by accident.
 */
import fs from "fs";
import { ethers, network } from "hardhat";
import type { BaseContract, ContractTransactionResponse } from "ethers";
import { LOCAL_NETWORKS, deploymentPath, writeDeployment, type ContractRecord } from "./lib/deployments";

const AMOY_CHAIN_ID = 80002n;

async function record(contract: BaseContract, confirmations: number): Promise<ContractRecord> {
  await contract.waitForDeployment();
  const tx = contract.deploymentTransaction() as ContractTransactionResponse;
  const receipt = await tx.wait(confirmations);
  if (!receipt) throw new Error("deployment receipt missing");
  return { address: await contract.getAddress(), blockNumber: receipt.blockNumber, txHash: receipt.hash };
}

async function main() {
  const isLocal = LOCAL_NETWORKS.has(network.name);
  if (!isLocal && fs.existsSync(deploymentPath(network.name)) && process.env.FORCE !== "1") {
    throw new Error(
      `deployments/${network.name}.json already exists. Set FORCE=1 to deploy a fresh set (the old addresses will be replaced).`,
    );
  }

  const signers = await ethers.getSigners();
  if (signers.length === 0) {
    throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY in contracts/.env (a throwaway testnet key).");
  }
  const deployer = signers[0];
  const { chainId } = await ethers.provider.getNetwork();
  if (network.name === "amoy" && chainId !== AMOY_CHAIN_ID) {
    throw new Error(`AMOY_RPC_URL points at chain ${chainId}, expected ${AMOY_CHAIN_ID}.`);
  }

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network   ${network.name} (chain ${chainId})`);
  console.log(`Deployer  ${deployer.address}`);
  console.log(`Balance   ${ethers.formatEther(balance)} ${isLocal ? "ETH" : "POL"}`);
  if (!isLocal) {
    // MockUSDC + implementation + factory use about 6M gas in total.
    const fee = await ethers.provider.getFeeData();
    const perGas = fee.maxFeePerGas ?? fee.gasPrice ?? 0n;
    const estimate = 6_500_000n * perGas;
    console.log(`Estimated ${ethers.formatEther(estimate)} POL at ${ethers.formatUnits(perGas, "gwei")} gwei`);
    if (balance < estimate) {
      throw new Error("Not enough POL for the deployment. Get test POL from https://faucet.polygon.technology");
    }
  }

  const confirmations = isLocal ? 1 : 2;

  console.log("\nDeploying MockUSDC...");
  const usdc = await ethers.deployContract("MockUSDC");
  const usdcRec = await record(usdc, confirmations);
  console.log(`  ${usdcRec.address}  (block ${usdcRec.blockNumber})`);

  console.log("Deploying ChitGroup implementation...");
  const impl = await ethers.deployContract("ChitGroup");
  const implRec = await record(impl, confirmations);
  console.log(`  ${implRec.address}  (block ${implRec.blockNumber})`);

  console.log("Deploying ChitFactory...");
  const factory = await ethers.deployContract("ChitFactory", [implRec.address]);
  const factoryRec = await record(factory, confirmations);
  console.log(`  ${factoryRec.address}  (block ${factoryRec.blockNumber})`);

  // Sanity checks against the freshly deployed code.
  const f = await ethers.getContractAt("ChitFactory", factoryRec.address);
  if ((await f.implementation()) !== implRec.address) throw new Error("factory implementation mismatch");
  if ((await usdc.getFunction("decimals")()) !== 6n) throw new Error("MockUSDC decimals != 6");

  writeDeployment({
    network: network.name,
    chainId: Number(chainId),
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    blockNumber: Math.min(usdcRec.blockNumber, implRec.blockNumber, factoryRec.blockNumber),
    contracts: { MockUSDC: usdcRec, ChitGroupImplementation: implRec, ChitFactory: factoryRec },
  });
  console.log(`\nWrote deployments/${network.name}.json`);

  console.log("\nNext:");
  if (!isLocal) console.log(`  npx hardhat run scripts/verify.ts --network ${network.name}`);
  console.log(`  npx hardhat run scripts/seed-demo.ts --network ${network.name}`);
  console.log(`  npx hardhat run scripts/export-abis.ts --network ${network.name}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
