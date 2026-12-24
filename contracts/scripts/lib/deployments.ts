import fs from "fs";
import path from "path";

export interface ContractRecord {
  address: string;
  blockNumber: number;
  txHash: string;
}

export interface Deployment {
  network: string;
  chainId: number;
  deployer: string;
  deployedAt: string;
  /** First block to scan for events (the earliest deployment tx). */
  blockNumber: number;
  contracts: {
    MockUSDC: ContractRecord;
    ChitGroupImplementation: ContractRecord;
    ChitFactory: ContractRecord;
  };
  demoGroup?: { address: string; blockNumber: number; organizer: string; members: string[] };
}

export const DEPLOYMENTS_DIR = path.join(__dirname, "..", "..", "deployments");

export function deploymentPath(network: string) {
  return path.join(DEPLOYMENTS_DIR, `${network}.json`);
}

export function readDeployment(network: string): Deployment {
  const file = deploymentPath(network);
  if (!fs.existsSync(file)) {
    throw new Error(`No deployment for "${network}" at ${file}. Run the deploy script for this network first.`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as Deployment;
}

export function writeDeployment(d: Deployment) {
  fs.mkdirSync(DEPLOYMENTS_DIR, { recursive: true });
  fs.writeFileSync(deploymentPath(d.network), JSON.stringify(d, null, 2) + "\n");
}

/** Networks whose addresses are throwaway and never committed to the frontend config. */
export const LOCAL_NETWORKS = new Set(["hardhat", "localhost"]);
