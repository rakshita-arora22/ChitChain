import { Interface, type InterfaceAbi } from "ethers";
import ChitFactoryAbi from "./abis/ChitFactory.json";
import ChitGroupAbi from "./abis/ChitGroup.json";
import MockUSDCAbi from "./abis/MockUSDC.json";
import { TARGET_CHAIN } from "./chains";

export const ABIS = {
  ChitFactory: ChitFactoryAbi as InterfaceAbi,
  ChitGroup: ChitGroupAbi as InterfaceAbi,
  MockUSDC: MockUSDCAbi as InterfaceAbi,
};

export const INTERFACES = {
  ChitFactory: new Interface(ABIS.ChitFactory),
  ChitGroup: new Interface(ABIS.ChitGroup),
  MockUSDC: new Interface(ABIS.MockUSDC),
};

export interface DeploymentInfo {
  network: string;
  chainId: number;
  deployedAt: string;
  startBlock: number;
  contracts: {
    MockUSDC: { address: string; blockNumber: number };
    ChitFactory: { address: string; blockNumber: number };
    ChitGroupImplementation: { address: string; blockNumber: number };
  };
  demoGroup: { address: string; blockNumber: number } | null;
}

// Written by contracts/scripts/export-abis.ts. deployments.local.json is
// git-ignored and may not exist, so both are loaded with a glob.
const files = import.meta.glob<Record<string, DeploymentInfo>>("./deployments*.json", { eager: true, import: "default" });
const all: Record<string, DeploymentInfo> = Object.assign({}, ...Object.values(files));

/** The deployment on the target chain, or null if the contracts aren't deployed there yet. */
export const DEPLOYMENT: DeploymentInfo | null = all[String(TARGET_CHAIN.id)] ?? null;
