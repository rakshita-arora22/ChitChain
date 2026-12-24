import { Banknote } from "lucide-react";
import type { AccountView, GroupDetail } from "../../data/types";
import { sameAddress } from "../../lib/groups";
import { GroupStatus, Phase } from "../../lib/phase";
import { contributeTx } from "../../web3/actions";
import { useTx } from "../../web3/tx";
import { useWallet } from "../../web3/wallet";
import { Badge, Button, Card, CardHeader, Countdown, InfoTip, Money, TERMS } from "../ui";
import { FaucetButton } from "./FaucetButton";

/** This round's contribution for the connected member: due, credit, penalty, deadline, status. */
export function ContributionPanel({ g, acct, phase }: { g: GroupDetail; acct: AccountView | undefined; phase: Phase }) {
  const w = useWallet();
  const tx = useTx();
  const me = g.members.find((m) => sameAddress(m.account, w.account));
  if (!me || g.state.status !== GroupStatus.Active) return null;

  const c = g.config;
  const s = g.state;
  const credit = me.credit < c.contributionAmount ? me.credit : c.contributionAmount;
  const late = phase === Phase.Grace;
  const open = phase === Phase.Contribution || phase === Phase.Grace;
  const net = c.contributionAmount - credit + (late ? c.latePenalty : 0n);
  const due = acct?.amountDue ?? net;
  const status = me.paidCurrentRound ? { label: "Paid", tone: "success" as const } : late ? { label: "Late: grace period", tone: "warning" as const } : open ? { label: "Payment due", tone: "warning" as const } : { label: "Missed: will default", tone: "danger" as const };

  return (
    <Card className="mb-6">
      <CardHeader title={`Round ${s.currentRound} contribution`} subtitle="Paid from your wallet; the contract computes the amount." action={<Badge tone={status.tone}>{status.label}</Badge>} />
      <div className="grid gap-6 md:grid-cols-[1fr_auto]">
        <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
          <Row label="Contribution">
            <Money value={c.contributionAmount} />
          </Row>
          <Row label={<>Dividend credit applied <InfoTip>{TERMS.credit}</InfoTip></>}>
            <Money value={-credit} className={credit > 0n ? "text-success" : undefined} />
          </Row>
          <Row label="Late penalty">{late && !me.paidCurrentRound ? <Money value={c.latePenalty} className="text-warning" /> : <span className="text-subtle">None</span>}</Row>
          <Row label="Net payable" strong>
            {me.paidCurrentRound ? <span className="text-success">Paid</span> : <Money value={due} />}
          </Row>
          <Row label={<>Your collateral <InfoTip>{TERMS.collateral}</InfoTip></>}>
            <Money value={me.collateral} />
          </Row>
          <Row label="Wallet balance">{acct ? <Money value={acct.tokenBalance} /> : "…"}</Row>
        </dl>
        <div className="flex flex-col items-start gap-3 md:items-end">
          {open && !me.paidCurrentRound && (
            <div className="md:text-right">
              <p className="text-[12px] text-subtle">{late ? "Grace period ends in" : "Window closes in"}</p>
              <Countdown target={late ? s.graceEnd : s.contributionEnd} className="text-2xl font-semibold" />
            </div>
          )}
          {open && !me.paidCurrentRound && (
            <div className="flex flex-wrap gap-2">
              {acct && acct.tokenBalance < due && <FaucetButton size="md" />}
              <Button icon={<Banknote className="size-4" />} onClick={() => tx.run(contributeTx(g.address, w.account!, due, late, credit, c.latePenalty))}>
                {late ? `Pay late` : "Pay"}
              </Button>
            </div>
          )}
          {!open && !me.paidCurrentRound && <p className="max-w-56 text-[13px] text-danger md:text-right">The payment window has closed. At settlement your dues are recovered from collateral.</p>}
        </div>
      </div>
    </Card>
  );
}

function Row({ label, strong, children }: { label: React.ReactNode; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/60 pb-2.5">
      <dt className="flex items-center gap-1.5 text-muted">{label}</dt>
      <dd className={strong ? "font-semibold" : "font-medium"}>{children}</dd>
    </div>
  );
}
