import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import type { GroupDetail } from "../../data/types";
import { formatBps } from "../../lib/money";
import { formatSeconds } from "../../lib/time";
import { AddressChip, Card, CardHeader, InfoTip, Money, TERMS } from "../ui";

function Row({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt className="flex items-center gap-1.5 text-muted">
        {label}
        {help && <InfoTip>{help}</InfoTip>}
      </dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

/** Every immutable parameter, plus what the organizer can and cannot do. */
export function RulesPanel({ group }: { group: GroupDetail }) {
  const c = group.config;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Financial rules" subtitle="Fixed at creation. Nobody can change them." />
        <dl className="divide-y divide-line">
          <Row label="Contribution per round">
            <Money value={c.contributionAmount} />
          </Row>
          <Row label="Members and rounds">
            <span className="num">
              {c.memberCount} members · {c.memberCount} rounds
            </span>
          </Row>
          <Row label="Pot per round" help={TERMS.pot}>
            <Money value={group.state.pot} />
          </Row>
          <Row label="Collateral per member" help={TERMS.collateral}>
            <Money value={c.collateralAmount} />
          </Row>
          <Row label="Organizer bond" help={TERMS.bond}>
            <Money value={c.organizerBond} />
          </Row>
          <Row label="Maximum discount" help={TERMS.discount}>
            <span>
              {formatBps(c.maxDiscountBps)} of pot · <Money value={group.maxDiscount} />
            </span>
          </Row>
          <Row label="Organizer commission" help={TERMS.commission}>
            {formatBps(c.commissionBps)} of the discount
          </Row>
          <Row label="Winner security retention" help={TERMS.retention}>
            {formatBps(c.winnerRetentionBps)} of payout
          </Row>
          <Row label="Late payment penalty">
            <Money value={c.latePenalty} />
          </Row>
          <Row label="No-reveal penalty">
            <Money value={c.noRevealPenalty} />
          </Row>
        </dl>
      </Card>
      <div className="space-y-5">
        <Card>
          <CardHeader title="Round timing" subtitle="Each round runs these windows back to back." />
          <dl className="divide-y divide-line">
            <Row label="Contribution window">{formatSeconds(c.contributionWindow)}</Row>
            <Row label="Grace period (late, with penalty)">{formatSeconds(c.gracePeriod)}</Row>
            <Row label="Commit sealed bids">{formatSeconds(c.commitDuration)}</Row>
            <Row label="Reveal bids">{formatSeconds(c.revealDuration)}</Row>
            <Row label="Organizer">
              <AddressChip address={group.organizer} />
            </Row>
          </dl>
        </Card>
        <OrganizerPowers />
      </div>
    </div>
  );
}

export function OrganizerPowers() {
  const can = ["Create the group and set its rules", "Manage the invite list while recruiting", "Start the group once every seat is filled", "Cancel before it starts (everyone is refunded)", "Withdraw their own commission and unused bond"];
  const cannot = [
    "Move or withdraw members' money",
    "Change any rule after creation",
    "See, change or cancel anyone's bid",
    "Pick or override a winner",
    "Block or delay settlement (anyone can settle)",
    "Skip a member, pause or upgrade the contract",
  ];
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-success" /> What the organizer can and cannot do</span>} subtitle="Enforced by the contract, not by trust." />
      <div className="grid gap-5 sm:grid-cols-2">
        <ul className="space-y-2.5">
          {can.map((x) => (
            <li key={x} className="flex gap-2 text-[13px] text-muted">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              {x}
            </li>
          ))}
        </ul>
        <ul className="space-y-2.5">
          {cannot.map((x) => (
            <li key={x} className="flex gap-2 text-[13px] text-muted">
              <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
              {x}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
