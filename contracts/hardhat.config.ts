import { HardhatUserConfig, subtask } from "hardhat/config";
import { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } from "hardhat/builtin-tasks/task-names";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config({ quiet: true });

const SOLC_VERSION = "0.8.24";

// Optional: compile with the solc npm package (solcjs) instead of downloading
// a native compiler. Only needed on machines that can't reach
// binaries.soliditylang.org. Usage: SOLCJS=1 npx hardhat compile
if (process.env.SOLCJS === "1") {
  subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args: { solcVersion: string }, _hre, runSuper) => {
    if (args.solcVersion === SOLC_VERSION) {
      return {
        compilerPath: require.resolve("solc/soljson.js"),
        isSolcJs: true,
        version: SOLC_VERSION,
        longVersion: "0.8.24+commit.e11b9ed9",
      };
    }
    return runSuper();
  });
}

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;

const config: HardhatUserConfig = {
  solidity: {
    version: SOLC_VERSION,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // Amoy supports Cancun, but if a deploy fails with an invalid-opcode
      // error, uncomment the next line.
      // evmVersion: "paris",
    },
  },
  networks: {
    hardhat: { accounts: { count: 30 } },
    localhost: { url: "http://127.0.0.1:8545" },
    amoy: {
      url: process.env.AMOY_RPC_URL || "https://rpc-amoy.polygon.technology",
      chainId: 80002,
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
      // Only if Amoy rejects transactions as underpriced: e.g. AMOY_GAS_PRICE_GWEI=40
      ...(process.env.AMOY_GAS_PRICE_GWEI ? { gasPrice: Number(process.env.AMOY_GAS_PRICE_GWEI) * 1e9 } : {}),
    },
  },
  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || "",
  },
  sourcify: { enabled: false },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "1",
    currency: "USD",
    outputFile: process.env.GAS_REPORT_FILE,
    noColors: !!process.env.GAS_REPORT_FILE,
  },
  mocha: { timeout: 120_000 },
};

export default config;
