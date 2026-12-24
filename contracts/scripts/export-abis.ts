/**
 * Copies contract ABIs and deployed addresses into the frontend.
 *
 *   npx hardhat run scripts/export-abis.ts
 *
 * Writes
 *   frontend/src/config/abis/{ChitFactory,ChitGroup,MockUSDC}.json   ABI only
 *   frontend/src/config/deployments.json        public networks (committed)
 *   frontend/src/config/deployments.local.json  hardhat/localhost (git-ignored)
 *
 * Each deployments file maps chainId -> { addresses, deployment block, demo group }.
 */
import fs from "fs";
import path from "path";
import { artifacts } from "hardhat";
import { DEPLOYMENTS_DIR, LOCAL_NETWORKS, type Deployment } from "./lib/deployments";

const FRONTEND_CONFIG = path.join(__dirname, "..", "..", "frontend", "src", "config");
const CONTRACTS = ["ChitFactory", "ChitGroup", "MockUSDC"] as const;

function toFrontend(d: Deployment) {
  return {
    network: d.network,
    chainId: d.chainId,
    deployedAt: d.deployedAt,
    startBlock: d.blockNumber,
    contracts: {
      MockUSDC: { address: d.contracts.MockUSDC.address, blockNumber: d.contracts.MockUSDC.blockNumber },
      ChitFactory: { address: d.contracts.ChitFactory.address, blockNumber: d.contracts.ChitFactory.blockNumber },
      ChitGroupImplementation: {
        address: d.contracts.ChitGroupImplementation.address,
        blockNumber: d.contracts.ChitGroupImplementation.blockNumber,
      },
    },
    demoGroup: d.demoGroup ? { address: d.demoGroup.address, blockNumber: d.demoGroup.blockNumber } : null,
  };
}

async function main() {
  fs.mkdirSync(path.join(FRONTEND_CONFIG, "abis"), { recursive: true });
  for (const name of CONTRACTS) {
    const { abi } = await artifacts.readArtifact(name);
    fs.writeFileSync(path.join(FRONTEND_CONFIG, "abis", `${name}.json`), JSON.stringify(abi, null, 2) + "\n");
    console.log(`abis/${name}.json`);
  }

  const pub: Record<string, ReturnType<typeof toFrontend>> = {};
  const local: Record<string, ReturnType<typeof toFrontend>> = {};
  const files = fs.existsSync(DEPLOYMENTS_DIR) ? fs.readdirSync(DEPLOYMENTS_DIR).filter((f) => f.endsWith(".json")) : [];
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(path.join(DEPLOYMENTS_DIR, f), "utf8")) as Deployment;
    (LOCAL_NETWORKS.has(d.network) ? local : pub)[String(d.chainId)] = toFrontend(d);
    console.log(`deployment ${d.network} (chain ${d.chainId}) -> ${LOCAL_NETWORKS.has(d.network) ? "deployments.local.json" : "deployments.json"}`);
  }
  fs.writeFileSync(path.join(FRONTEND_CONFIG, "deployments.json"), JSON.stringify(pub, null, 2) + "\n");
  fs.writeFileSync(path.join(FRONTEND_CONFIG, "deployments.local.json"), JSON.stringify(local, null, 2) + "\n");
  if (Object.keys(pub).length === 0) console.log("No public deployment yet: deployments.json is empty ({}).");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
