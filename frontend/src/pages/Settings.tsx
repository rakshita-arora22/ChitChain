import { useState } from "react";
import { FlaskConical, KeyRound, Network, Sparkles, Trash2 } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { Button, Card, CardHeader, Input, Modal, useToast } from "../components/ui";
import { TARGET_CHAIN, readRpcUrls, setRpcOverride } from "../config/chains";
import { cn } from "../lib/cn";
import { clearRevealKeys, countRevealKeys } from "../lib/revealKeys";
import { DEMO_MODE, setDemoMode, useSettings } from "../settings";
import { clearEventCache } from "../web3/indexer";
import { currentRpcUrl, resetRpc } from "../web3/provider";

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-surface-3 ring-1 ring-line-strong")}
    >
      <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
    </button>
  );
}

function Row({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-primary-soft">{icon}</span>
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-0.5 max-w-xl text-[13px] text-muted">{text}</p>
        </div>
      </div>
      <div className="shrink-0 sm:pl-6">{children}</div>
    </div>
  );
}

export function SettingsPage() {
  const { reduceMotion, setReduceMotion } = useSettings();
  const toast = useToast();
  const [rpc, setRpc] = useState(() => {
    try {
      return localStorage.getItem("chitchain:rpc-override") ?? "";
    } catch {
      return "";
    }
  });
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [keys, setKeys] = useState(countRevealKeys);
  const [confirmClear, setConfirmClear] = useState(false);

  const saveRpc = () => {
    const v = rpc.trim();
    if (v && !/^https?:\/\/\S+$/.test(v)) return setRpcError("Enter an http(s) URL.");
    setRpcError(null);
    setRpcOverride(v || null);
    resetRpc();
    clearEventCache();
    toast.push({ tone: "success", title: v ? "RPC endpoint saved" : "Using the default RPC", message: `Reads now go to ${readRpcUrls()[0]}.` });
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Stored in this browser only." />
      <Card>
        <CardHeader title="App" />
        <div className="divide-y divide-line">
          <Row
            icon={<FlaskConical className="size-4" />}
            title="Demo mode"
            text={
              <>
                Browse the app with sample groups instead of live contracts. A permanent <strong>"Demo data — not on-chain"</strong> banner is shown, transactions are disabled, and live and demo data are never mixed (switching reloads the app).
              </>
            }
          >
            <Toggle checked={DEMO_MODE} onChange={(v) => setDemoMode(v)} label="Demo mode" />
          </Row>
          <Row icon={<Sparkles className="size-4" />} title="Reduce motion" text="Turns off animations and transitions. The app also follows your system's reduced-motion setting.">
            <Toggle checked={reduceMotion} onChange={setReduceMotion} label="Reduce motion" />
          </Row>
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Network" subtitle={`Read-only access to ${TARGET_CHAIN.name} (chain ${TARGET_CHAIN.id}). Your wallet uses its own RPC for transactions.`} />
        <Row icon={<Network className="size-4" />} title="RPC endpoint override" text={<>Currently reading from <span className="num break-all text-text">{currentRpcUrl()}</span>. Leave empty for the default{TARGET_CHAIN.rpcUrls.length > 1 ? " (with a fallback)" : ""}.</>}>
          <div className="flex w-full flex-col gap-2 sm:w-96 sm:flex-row">
            <Input aria-label="RPC URL" placeholder={TARGET_CHAIN.rpcUrls[0]} value={rpc} onChange={(e) => setRpc(e.target.value)} error={rpcError} className="flex-1" />
            <Button variant="secondary" onClick={saveRpc}>
              Save
            </Button>
          </div>
        </Row>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Privacy" />
        <Row
          icon={<KeyRound className="size-4" />}
          title="Reveal-key cache"
          text={`${keys} sealed-bid reveal key${keys === 1 ? "" : "s"} saved in this browser. They never leave your device.`}
        >
          <Button variant="danger" icon={<Trash2 className="size-4" />} disabled={keys === 0} onClick={() => setConfirmClear(true)}>
            Clear reveal keys
          </Button>
        </Row>
      </Card>

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear every saved reveal key?"
        description="If you have a bid that isn't revealed yet and you don't have its downloaded key file, you won't be able to reveal it, and the no-reveal penalty will be taken from your collateral."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Keep them
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                clearRevealKeys();
                setKeys(countRevealKeys());
                setConfirmClear(false);
                toast.push({ tone: "success", title: "Reveal keys cleared" });
              }}
            >
              Clear keys
            </Button>
          </>
        }
      />
    </>
  );
}
