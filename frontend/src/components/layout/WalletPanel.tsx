import { LogOut, Wallet, AlertTriangle } from "lucide-react";
import { TARGET_CHAIN } from "../../config/chains";
import { cn } from "../../lib/cn";
import { useWallet } from "../../web3/wallet";
import { AddressChip, Avatar, Badge, Button, Tooltip } from "../ui";

/** Bottom of the sidebar: wallet, network and connection status. */
export function WalletPanel({ collapsed }: { collapsed: boolean }) {
  const w = useWallet();

  if (w.status === "unavailable") {
    return collapsed ? (
      <Tooltip content="No wallet detected. Install MetaMask to transact.">
        <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-subtle">
          <Wallet className="size-4" />
        </span>
      </Tooltip>
    ) : (
      <div className="rounded-card bg-surface-2/70 p-3.5 hairline">
        <p className="text-[13px] font-medium">No wallet detected</p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">You can browse every group read-only. To join or bid, install MetaMask.</p>
        <Button href="https://metamask.io/download/" size="sm" variant="secondary" className="mt-3" full>
          Get MetaMask
        </Button>
      </div>
    );
  }

  if (w.status !== "connected" || !w.account) {
    return collapsed ? (
      <Tooltip content="Connect wallet">
        <button onClick={() => w.connect()} aria-label="Connect wallet" className="grid size-10 place-items-center rounded-xl bg-primary-strong text-white">
          <Wallet className="size-4" />
        </button>
      </Tooltip>
    ) : (
      <Button onClick={() => w.connect()} loading={w.status === "connecting"} icon={<Wallet className="size-4" />} full>
        Connect wallet
      </Button>
    );
  }

  const network = w.wrongNetwork ? (
    <Badge tone="danger" icon={<AlertTriangle className="size-3" />}>
      Wrong network
    </Badge>
  ) : (
    <Badge tone="success" dot>
      {TARGET_CHAIN.name}
    </Badge>
  );

  if (collapsed) {
    return (
      <Tooltip content={`${w.account} · ${w.wrongNetwork ? "Wrong network" : TARGET_CHAIN.name}`}>
        <span className={cn("relative grid size-10 place-items-center")}>
          <Avatar address={w.account} size={32} />
          <span className={cn("absolute right-0.5 bottom-0.5 size-2.5 rounded-full ring-2 ring-bg", w.wrongNetwork ? "bg-danger" : "bg-success")} />
        </span>
      </Tooltip>
    );
  }

  return (
    <div className="rounded-card bg-surface-2/70 p-3 hairline">
      <div className="flex items-center gap-2.5">
        <Avatar address={w.account} size={34} />
        <div className="min-w-0 flex-1">
          <AddressChip address={w.account} avatar={false} />
          <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-subtle">
            <span className="size-1.5 rounded-full bg-success" aria-hidden /> Connected
          </div>
        </div>
        <button onClick={() => w.disconnect()} aria-label="Disconnect" className="rounded-lg p-1.5 text-subtle transition-colors hover:bg-surface-3 hover:text-text">
          <LogOut className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center justify-between">
        {network}
        {w.wrongNetwork && (
          <button onClick={() => w.switchNetwork()} className="text-[12px] font-medium text-primary-soft hover:underline">
            Switch
          </button>
        )}
      </div>
    </div>
  );
}
