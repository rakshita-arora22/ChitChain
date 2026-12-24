/**
 * Verifies MockUSDC, the ChitGroup implementation and ChitFactory on
 * Polygonscan (Etherscan API v2, one key for all chains).
 *
 *   npx hardhat run scripts/verify.ts --network amoy
 *
 * Group clones don't need verifying: Polygonscan detects EIP-1167 proxies and
 * shows the implementation's verified source (use "Is this a proxy?" on a
 * group's page once if it doesn't pick it up automatically).
 */
import hre, { network } from "hardhat";
import { LOCAL_NETWORKS, readDeployment } from "./lib/deployments";

async function verify(label: string, address: string, constructorArguments: unknown[], contract: string) {
  console.log(`Verifying ${label} at ${address}...`);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await hre.run("verify:verify", { address, constructorArguments, contract });
      return;
    } catch (err) {
      const msg = String((err as Error).message ?? err);
      if (/already verified/i.test(msg)) {
        console.log("  already verified");
        return;
      }
      // The explorer often hasn't indexed the bytecode right after deployment.
      if (attempt < 5 && /does not have bytecode|not found|unable to locate|try again/i.test(msg)) {
        console.log(`  explorer not ready yet, retrying in 15s (${attempt}/4)`);
        await new Promise((r) => setTimeout(r, 15_000));
        continue;
      }
      throw err;
    }
  }
}

async function main() {
  if (LOCAL_NETWORKS.has(network.name)) throw new Error("Nothing to verify on a local network.");
  if (!process.env.ETHERSCAN_API_KEY) throw new Error("Set ETHERSCAN_API_KEY in contracts/.env (an Etherscan v2 key).");
  const d = readDeployment(network.name);
  const c = d.contracts;
  await verify("MockUSDC", c.MockUSDC.address, [], "contracts/MockUSDC.sol:MockUSDC");
  await verify("ChitGroup implementation", c.ChitGroupImplementation.address, [], "contracts/ChitGroup.sol:ChitGroup");
  await verify("ChitFactory", c.ChitFactory.address, [c.ChitGroupImplementation.address], "contracts/ChitFactory.sol:ChitFactory");

  const base = network.name === "amoy" ? "https://amoy.polygonscan.com/address/" : "";
  console.log("\nVerified:");
  for (const [name, rec] of Object.entries(c)) console.log(`  ${name.padEnd(24)} ${base}${rec.address}#code`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
