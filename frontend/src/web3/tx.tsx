import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Contract, type JsonRpcSigner, type TransactionReceipt, type TransactionResponse } from "ethers";
import { ABIS } from "../config/contracts";
import { TARGET_CHAIN, explorerTx } from "../config/chains";
import { Button, Modal, TxStatus, useToast, type TxState } from "../components/ui";
import { formatUSDC } from "../lib/money";
import { decodeError } from "./errors";
import { requestRefresh } from "./refresh";
import { useWallet } from "./wallet";
import { DEMO_MODE } from "../settings";

export interface TxRequest {
  /** Action name, e.g. "Pay contribution". */
  title: string;
  description?: ReactNode;
  /** Rows shown on the confirmation screen before anything is signed. */
  review?: { label: string; value: ReactNode }[];
  /**
   * ERC-20 approval needed first. The allowance is re-checked every time the
   * user confirms (or retries), and the step is skipped if it already covers
   * the amount. `amount` may be a function so it's read fresh at send time
   * (a contribution's due amount grows when the grace period starts).
   */
  approve?: { token: string; spender: string; amount: bigint | (() => Promise<bigint>); label?: string };
  send(signer: JsonRpcSigner): Promise<TransactionResponse>;
  onConfirmed?(receipt: TransactionReceipt): void;
  successTitle?: string;
  successMessage?: string;
  /** Extra content on the success screen. */
  successContent?: ReactNode;
  confirmLabel?: string;
}

type Stage = "review" | "running" | "done" | "failed";

interface StepState {
  state: TxState;
  hash?: string;
  error?: string;
}

interface Running {
  req: TxRequest;
  stage: Stage;
  approve: StepState;
  action: StepState;
}

const TxContext = createContext<{ run(req: TxRequest): Promise<boolean>; busy: boolean } | null>(null);

/**
 * One transaction manager for the whole app. Every transaction goes through
 * review → (approve) → sign → pending → confirmed | failed, in a modal with
 * explorer links. Custom errors are decoded into plain English; a rejection
 * in the wallet just closes the dialog.
 */
export function TxProvider({ children }: { children: ReactNode }) {
  const wallet = useWallet();
  const toast = useToast();
  const [cur, setCur] = useState<Running | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
  }, []);

  const run = useCallback((req: TxRequest) => {
    if (DEMO_MODE) {
      toast.push({ tone: "info", title: "Demo mode is read-only", message: "Turn off demo mode in Settings to send real transactions." });
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      resolver.current?.(false);
      resolver.current = resolve;
      setCur({
        req,
        stage: "review",
        approve: { state: req.approve ? "idle" : "skipped" },
        action: { state: "idle" },
      });
    });
  }, [toast]);

  const patch = (fn: (r: Running) => Running) => setCur((c) => (c ? fn(c) : c));

  const execute = useCallback(async () => {
    if (!cur) return;
    const { req } = cur;
    patch((c) => ({ ...c, stage: "running", action: c.action.state === "failed" ? { state: "idle" } : c.action }));
    let step: "approve" | "action" = "approve";
    try {
      const signer = await wallet.getSigner();
      const owner = await signer.getAddress();

      if (req.approve) {
        const token = new Contract(req.approve.token, ABIS.MockUSDC, signer);
        const amount = typeof req.approve.amount === "function" ? await req.approve.amount() : req.approve.amount;
        const allowance: bigint = await token.allowance(owner, req.approve.spender);
        if (allowance >= amount) {
          patch((c) => ({ ...c, approve: c.approve.state === "confirmed" ? c.approve : { state: "skipped" } }));
        } else {
          patch((c) => ({ ...c, approve: { state: "awaiting-signature" } }));
          const tx: TransactionResponse = await token.approve(req.approve.spender, amount);
          patch((c) => ({ ...c, approve: { state: "pending", hash: tx.hash } }));
          const rc = await tx.wait();
          if (!rc || rc.status !== 1) throw new Error("Approval failed");
          patch((c) => ({ ...c, approve: { state: "confirmed", hash: tx.hash } }));
        }
      }

      step = "action";
      patch((c) => ({ ...c, action: { state: "awaiting-signature" } }));
      const tx = await req.send(signer);
      patch((c) => ({ ...c, action: { state: "pending", hash: tx.hash } }));
      const rc = await tx.wait();
      if (!rc || rc.status !== 1) throw new Error("Transaction reverted");
      patch((c) => ({ ...c, stage: "done", action: { state: "confirmed", hash: tx.hash } }));
      requestRefresh();
      req.onConfirmed?.(rc);
      const link = explorerTx(tx.hash);
      toast.push({
        tone: "success",
        title: req.successTitle ?? `${req.title}: confirmed`,
        message: req.successMessage,
        link: link ? { href: link, label: "View transaction" } : undefined,
      });
      finish(true);
    } catch (err) {
      const d = decodeError(err);
      if (d.kind === "rejected") {
        // Quietly back to the review screen; the user can confirm again or close.
        patch((c) => ({ ...c, stage: "review", [step]: { state: "idle" } }));
        return;
      }
      patch((c) => ({ ...c, stage: "failed", [step]: { ...c[step], state: "failed", error: d.message } }));
      if (d.name === "WrongPhase") requestRefresh();
    }
  }, [cur, wallet, toast, finish]);

  const close = useCallback(() => {
    if (cur && cur.stage !== "done") finish(false);
    setCur(null);
  }, [cur, finish]);

  const value = useMemo(() => ({ run, busy: cur?.stage === "running" }), [run, cur?.stage]);
  const req = cur?.req;

  let footer: ReactNode = null;
  if (cur && req) {
    if (cur.stage === "done") {
      footer = <Button onClick={close}>Done</Button>;
    } else if (wallet.status !== "connected") {
      footer = (
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button onClick={() => wallet.connect()} loading={wallet.status === "connecting"}>
            Connect wallet
          </Button>
        </>
      );
    } else if (wallet.wrongNetwork) {
      footer = (
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button onClick={() => wallet.switchNetwork()}>Switch to {TARGET_CHAIN.name}</Button>
        </>
      );
    } else {
      footer = (
        <>
          <Button variant="ghost" onClick={close} disabled={cur.stage === "running"}>
            {cur.stage === "failed" ? "Close" : "Cancel"}
          </Button>
          <Button onClick={execute} loading={cur.stage === "running"}>
            {cur.stage === "failed" ? "Try again" : (req.confirmLabel ?? "Confirm")}
          </Button>
        </>
      );
    }
  }

  return (
    <TxContext.Provider value={value}>
      {children}
      <Modal
        open={!!cur}
        onClose={close}
        dismissible={cur?.stage !== "running"}
        title={cur?.stage === "done" ? (req?.successTitle ?? "Confirmed") : (req?.title ?? "")}
        description={cur?.stage === "done" ? req?.successMessage : req?.description}
        footer={footer}
      >
        {cur && req && (
          <div className="space-y-4">
            {cur.stage === "done" && req.successContent}
            {cur.stage !== "done" && req.review && req.review.length > 0 && (
              <dl className="divide-y divide-line rounded-control bg-surface-2/50 hairline">
                {req.review.map((r) => (
                  <div key={r.label} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                    <dt className="text-muted">{r.label}</dt>
                    <dd className="text-right font-medium">{r.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {(cur.stage !== "review" || cur.approve.state !== "skipped" || req.approve) && (
              <div className="space-y-2">
                {req.approve && (
                  <TxStatus
                    label={req.approve.label ?? (typeof req.approve.amount === "bigint" ? `Approve ${formatUSDC(req.approve.amount)} mUSDC` : "Approve mUSDC")}
                    state={cur.approve.state}
                    hash={cur.approve.hash}
                    error={cur.approve.error}
                  />
                )}
                <TxStatus label={req.title} state={cur.action.state} hash={cur.action.hash} error={cur.action.error} />
              </div>
            )}
            {cur.stage === "review" && req.approve && (
              <p className="text-[12.5px] text-subtle">
                Approval lets this group pull exactly the amount shown, once. If you've already approved enough, that step is skipped.
              </p>
            )}
          </div>
        )}
      </Modal>
    </TxContext.Provider>
  );
}

export function useTx() {
  const ctx = useContext(TxContext);
  if (!ctx) throw new Error("useTx outside TxProvider");
  return ctx;
}
