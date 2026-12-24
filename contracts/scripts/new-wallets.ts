/**
 * Generates fresh throwaway wallets for the Amoy deployment and demo, and
 * prints .env lines to paste into contracts/.env. Nothing is written to disk.
 *
 *   npx hardhat run scripts/new-wallets.ts            # 1 deployer + 4 demo wallets
 *   COUNT=6 npx hardhat run scripts/new-wallets.ts    # 1 deployer + 6 demo wallets
 *
 * These keys are for testnet only. Never send real funds to them.
 */
import { Wallet } from "ethers";

const count = Number(process.env.COUNT ?? 4);
if (count < 4 || count > 21) throw new Error("COUNT must be 4..21 (organizer + 3..20 members)");

const deployer = Wallet.createRandom();
const demo = Array.from({ length: count }, () => Wallet.createRandom());

console.log("# Paste into contracts/.env (testnet only; never reuse these keys)\n");
console.log(`DEPLOYER_PRIVATE_KEY=${deployer.privateKey}`);
console.log(`DEMO_KEYS=${demo.map((w) => w.privateKey).join(",")}\n`);
console.log(`# Fund this address with test POL: ${deployer.address}`);
demo.forEach((w, i) => console.log(`# ${i === 0 ? "organizer" : `member ${i}`}: ${w.address}`));
