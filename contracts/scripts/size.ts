import { artifacts } from "hardhat";

// Prints deployed bytecode sizes against the EIP-170 limit (24,576 bytes).
const LIMIT = 24_576;

async function main() {
  for (const name of ["ChitGroup", "ChitFactory", "MockUSDC"]) {
    const a = await artifacts.readArtifact(name);
    const bytes = (a.deployedBytecode.length - 2) / 2;
    const pct = ((bytes / LIMIT) * 100).toFixed(1);
    console.log(`${name.padEnd(12)} ${bytes.toLocaleString().padStart(7)} bytes  (${pct}% of limit)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
