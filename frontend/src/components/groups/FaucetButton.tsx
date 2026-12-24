import { Droplets } from "lucide-react";
import { Button, Tooltip } from "../ui";
import { useTokenInfo } from "../../data/hooks";
import { faucetTx } from "../../web3/actions";
import { useChainNow } from "../../web3/clock";
import { useTx } from "../../web3/tx";
import { useWallet } from "../../web3/wallet";
import { formatDuration } from "../../lib/time";

/** Mints 10,000 test mUSDC (once per hour per address). */
export function FaucetButton({ size = "sm", variant = "secondary" }: { size?: "sm" | "md"; variant?: "secondary" | "outline" | "ghost" }) {
  const { account } = useWallet();
  const info = useTokenInfo(account);
  const tx = useTx();
  const now = useChainNow();
  if (!account) return null;
  const waitFor = info.data && info.data.faucetAvailableAt > now ? info.data.faucetAvailableAt - now : 0;
  const button = (
    <Button size={size} variant={variant} icon={<Droplets className="size-4" />} disabled={waitFor > 0} onClick={() => tx.run(faucetTx())}>
      Get test mUSDC
    </Button>
  );
  return waitFor > 0 ? (
    <Tooltip content={`Faucet reopens in ${formatDuration(waitFor)}`}>
      <span tabIndex={0}>{button}</span>
    </Tooltip>
  ) : (
    button
  );
}
