import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Globe2, Lock, Rocket, Sparkles, Wallet, Zap } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { FaucetButton } from "../components/groups/FaucetButton";
import { Button, Card, CardHeader, EmptyState, InfoTip, Input, Money, Select, Stepper, TERMS, type Step } from "../components/ui";
import { explorerAddress } from "../config/chains";
import { DEPLOYMENT } from "../config/contracts";
import { useTokenInfo } from "../data/hooks";
import { cn } from "../lib/cn";
import { formatBps, formatUSDC, parseUSDC, previewRound } from "../lib/money";
import { formatSeconds, formatDuration } from "../lib/time";
import { LIMITS, amountError, byteLength, parseInvitees, parsePercentToBps, toSeconds, UNITS, type DurationUnit } from "../lib/validation";
import { createGroupTx, type CreateGroupInput } from "../web3/actions";
import { useTx } from "../web3/tx";
import { useWallet } from "../web3/wallet";
import { DEMO_MODE } from "../settings";

interface Duration {
  value: string;
  unit: DurationUnit;
}

interface Form {
  name: string;
  description: string;
  inviteOnly: boolean;
  invitees: string;
  contribution: string;
  members: number;
  collateral: string;
  bond: string;
  maxDiscount: string; // percent of pot
  commission: string; // percent of discount
  contributionWindow: Duration;
  grace: Duration;
  commit: Duration;
  reveal: Duration;
  latePenalty: string;
  noRevealPenalty: string;
  retention: string; // percent of gross payout
}

const INITIAL: Form = {
  name: "",
  description: "",
  inviteOnly: false,
  invitees: "",
  contribution: "100",
  members: 5,
  collateral: "100",
  bond: "50",
  maxDiscount: "20",
  commission: "5",
  contributionWindow: { value: "3", unit: "days" },
  grace: { value: "1", unit: "days" },
  commit: { value: "1", unit: "days" },
  reveal: { value: "1", unit: "days" },
  latePenalty: "5",
  noRevealPenalty: "10",
  retention: "20",
};

/** Demo preset (spec §5): one auction round takes 3 minutes. Same as contracts/scripts/lib/demo-preset.ts. */
const DEMO_PRESET: Pick<Form, "contributionWindow" | "grace" | "commit" | "reveal"> = {
  contributionWindow: { value: "60", unit: "seconds" },
  grace: { value: "30", unit: "seconds" },
  commit: { value: "45", unit: "seconds" },
  reveal: { value: "45", unit: "seconds" },
};

type Errors = Partial<Record<keyof Form | "invitees", string>>;

function validate(f: Form, organizer: string | null): { errors: Errors; input: CreateGroupInput | null; invitees: string[] } {
  const e: Errors = {};
  const nameBytes = byteLength(f.name.trim());
  if (nameBytes === 0) e.name = "Give the group a name.";
  else if (nameBytes > LIMITS.maxNameBytes) e.name = `At most ${LIMITS.maxNameBytes} bytes.`;
  if (byteLength(f.description) > LIMITS.maxDescriptionBytes) e.description = `At most ${LIMITS.maxDescriptionBytes} bytes.`;

  const inv = parseInvitees(f.invitees);
  if (f.inviteOnly) {
    if (inv.invalid.length) e.invitees = `Not an address: ${inv.invalid[0]}`;
    else if (inv.addresses.length > LIMITS.maxInvitees) e.invitees = `At most ${LIMITS.maxInvitees} at creation; add more later.`;
    else if (organizer && inv.addresses.includes(organizer.toLowerCase())) e.invitees = "You can't invite yourself: the organizer can't be a member.";
  }

  e.contribution = amountError(f.contribution, { label: "Contribution" }) ?? undefined;
  const C = parseUSDC(f.contribution) ?? 0n;
  if (!Number.isInteger(f.members) || f.members < LIMITS.minMembers || f.members > LIMITS.maxMembers) e.members = `Between ${LIMITS.minMembers} and ${LIMITS.maxMembers}.`;
  e.collateral = amountError(f.collateral, { label: "Collateral", min: C }) ?? undefined;
  e.bond = amountError(f.bond, { label: "Bond", allowZero: true }) ?? undefined;
  const maxD = parsePercentToBps(f.maxDiscount);
  if (maxD === null || maxD < 1 || maxD > LIMITS.maxDiscountBps) e.maxDiscount = "Between 0.01% and 50%.";
  const comm = parsePercentToBps(f.commission);
  if (comm === null || comm > LIMITS.maxCommissionBps) e.commission = "Between 0% and 20%.";
  const ret = parsePercentToBps(f.retention);
  if (ret === null || ret > LIMITS.maxRetentionBps) e.retention = "Between 0% and 100%.";
  e.latePenalty = amountError(f.latePenalty, { label: "Late penalty", allowZero: true }) ?? undefined;
  e.noRevealPenalty = amountError(f.noRevealPenalty, { label: "No-reveal penalty", allowZero: true }) ?? undefined;

  const dur = (d: Duration, allowZero: boolean, key: keyof Form) => {
    const s = toSeconds(d.value, d.unit);
    if (s === null) e[key] = "Whole numbers only.";
    else if (!allowZero && s === 0) e[key] = "Must be at least 1 second.";
    else if (s > LIMITS.maxDuration) e[key] = "At most 30 days.";
    return s ?? 0;
  };
  const cw = dur(f.contributionWindow, false, "contributionWindow");
  const gp = dur(f.grace, true, "grace");
  const cd = dur(f.commit, false, "commit");
  const rd = dur(f.reveal, false, "reveal");

  for (const k of Object.keys(e) as (keyof Errors)[]) if (!e[k]) delete e[k];
  if (Object.keys(e).length) return { errors: e, input: null, invitees: inv.addresses };
  return {
    errors: e,
    invitees: f.inviteOnly ? inv.addresses : [],
    input: {
      name: f.name.trim(),
      description: f.description.trim(),
      inviteOnly: f.inviteOnly,
      contributionAmount: C,
      memberCount: f.members,
      collateralAmount: parseUSDC(f.collateral)!,
      organizerBond: parseUSDC(f.bond)!,
      maxDiscountBps: maxD!,
      commissionBps: comm!,
      winnerRetentionBps: ret!,
      latePenalty: parseUSDC(f.latePenalty)!,
      noRevealPenalty: parseUSDC(f.noRevealPenalty)!,
      contributionWindow: cw,
      gracePeriod: gp,
      commitDuration: cd,
      revealDuration: rd,
    },
  };
}

const STEP_FIELDS: (keyof Errors)[][] = [
  ["name", "description", "invitees"],
  ["contribution", "members", "collateral", "bond", "maxDiscount", "commission"],
  ["contributionWindow", "grace", "commit", "reveal", "latePenalty", "noRevealPenalty", "retention"],
];
const STEP_LABELS = ["Basics", "Financials", "Rules & timing", "Review & deploy"];

export function CreateGroupPage() {
  const w = useWallet();
  const tx = useTx();
  const token = useTokenInfo(w.account);
  const [form, setForm] = useState<Form>(INITIAL);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Set<number>>(new Set());
  const [created, setCreated] = useState<string | null>(null);
  const { errors, input, invitees } = useMemo(() => validate(form, w.account), [form, w.account]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const stepErrors = (i: number) => STEP_FIELDS[i]?.filter((k) => errors[k]) ?? [];
  const show = (k: keyof Errors) => (touched.has(STEP_FIELDS.findIndex((fs) => fs.includes(k))) ? errors[k] : undefined);

  const next = () => {
    setTouched((t) => new Set(t).add(step));
    if (stepErrors(step).length === 0) setStep((s) => Math.min(3, s + 1));
  };

  const steps: Step[] = STEP_LABELS.map((label, i) => ({ label, status: i < step ? "done" : i === step ? "current" : "upcoming" }));

  if (!DEPLOYMENT && !DEMO_MODE) {
    return (
      <>
        <PageHeader title="Create Group" />
        <EmptyState title="Contracts aren't deployed on this network" message="Deploy the factory and run the export script first (see the README)." />
      </>
    );
  }

  if (created) return <CreatedPanel address={created} name={input?.name ?? form.name} onAnother={() => (setCreated(null), setForm(INITIAL), setStep(0), setTouched(new Set()))} />;

  const deploy = async () => {
    if (!input) return;
    await tx.run(createGroupTx(input, invitees, setCreated));
  };

  return (
    <>
      <PageHeader title="Create Group" subtitle="Set the rules once. After deployment, nobody (including you) can change them." />
      <Card className="mb-6" padding="sm">
        <Stepper steps={steps} className="px-1" />
      </Card>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }}>
          {step === 0 && (
            <Card>
              <CardHeader title="Basics" subtitle="How the group appears in Explore." />
              <div className="grid gap-5">
                <Input label="Group name" placeholder="e.g. Office Savings Circle" value={form.name} onChange={(e) => set("name", e.target.value)} error={show("name")} maxLength={80} />
                <div>
                  <label htmlFor="desc" className="mb-1.5 block text-[13px] font-medium text-muted">
                    Description <span className="text-subtle">(optional)</span>
                  </label>
                  <textarea
                    id="desc"
                    rows={3}
                    value={form.description}
                    onChange={(e) => set("description", e.target.value)}
                    className="w-full rounded-control bg-surface-2 px-3.5 py-2.5 text-sm hairline outline-none placeholder:text-subtle focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                    placeholder="Who it's for and what it's saving towards"
                  />
                  <p className={cn("mt-1.5 text-[12.5px]", show("description") ? "text-danger" : "text-subtle")}>{show("description") ?? `${byteLength(form.description)} / ${LIMITS.maxDescriptionBytes}`}</p>
                </div>
                <fieldset>
                  <legend className="mb-2 text-[13px] font-medium text-muted">Visibility</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Choice active={!form.inviteOnly} onClick={() => set("inviteOnly", false)} icon={<Globe2 className="size-4" />} title="Public" text="Anyone can find and join it." />
                    <Choice active={form.inviteOnly} onClick={() => set("inviteOnly", true)} icon={<Lock className="size-4" />} title="Invite only" text="Only addresses you list can join." />
                  </div>
                </fieldset>
                {form.inviteOnly && (
                  <div>
                    <label htmlFor="inv" className="mb-1.5 block text-[13px] font-medium text-muted">
                      Invitee addresses <span className="text-subtle">(one per line; you can add more until the group starts)</span>
                    </label>
                    <textarea
                      id="inv"
                      rows={4}
                      value={form.invitees}
                      onChange={(e) => set("invitees", e.target.value)}
                      className="num w-full rounded-control bg-surface-2 px-3.5 py-2.5 text-[13px] hairline outline-none placeholder:text-subtle focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                      placeholder={"0x…\n0x…"}
                    />
                    <p className={cn("mt-1.5 text-[12.5px]", show("invitees") ? "text-danger" : "text-subtle")}>{show("invitees") ?? `${invitees.length} valid address${invitees.length === 1 ? "" : "es"}`}</p>
                  </div>
                )}
              </div>
            </Card>
          )}

          {step === 1 && (
            <Card>
              <CardHeader title="Financials" subtitle="Amounts are in mUSDC, the test stablecoin." />
              <div className="grid gap-5 sm:grid-cols-2">
                <Input label="Contribution per round" inputMode="decimal" value={form.contribution} onChange={(e) => set("contribution", e.target.value)} trailing="mUSDC" error={show("contribution")} />
                <div>
                  <Input
                    label="Members"
                    type="number"
                    min={LIMITS.minMembers}
                    max={LIMITS.maxMembers}
                    value={String(form.members)}
                    onChange={(e) => set("members", Number(e.target.value))}
                    error={show("members")}
                    hint={`${LIMITS.minMembers}–${LIMITS.maxMembers}`}
                  />
                </div>
                <Input label="Rounds" value={String(form.members || "")} readOnly disabled hint="Always equals members: each member wins exactly once." />
                <Input
                  label={<>Collateral per member <InfoTip>{TERMS.collateral}</InfoTip></>}
                  inputMode="decimal"
                  value={form.collateral}
                  onChange={(e) => set("collateral", e.target.value)}
                  trailing="mUSDC"
                  error={show("collateral")}
                  hint="At least the contribution."
                />
                <Input label={<>Your organizer bond <InfoTip>{TERMS.bond}</InfoTip></>} inputMode="decimal" value={form.bond} onChange={(e) => set("bond", e.target.value)} trailing="mUSDC" error={show("bond")} hint="Optional. Shows members you have skin in the game." />
                <Input label={<>Maximum winning discount <InfoTip>{TERMS.discount}</InfoTip></>} inputMode="decimal" value={form.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} trailing="% of pot" error={show("maxDiscount")} hint="Up to 50%." />
                <Input label={<>Organizer commission <InfoTip>{TERMS.commission}</InfoTip></>} inputMode="decimal" value={form.commission} onChange={(e) => set("commission", e.target.value)} trailing="% of discount" error={show("commission")} hint="Up to 20% of the winning discount, never of the pot." />
              </div>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardHeader
                title="Rules and timing"
                subtitle="Each round runs these windows back to back."
                action={
                  <Button size="sm" variant="secondary" icon={<Zap className="size-3.5" />} onClick={() => setForm((f) => ({ ...f, ...DEMO_PRESET }))}>
                    Demo preset
                  </Button>
                }
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <DurationField label="Contribution window" value={form.contributionWindow} onChange={(d) => set("contributionWindow", d)} error={show("contributionWindow")} />
                <DurationField label="Grace period" hint="Late payments allowed, with the penalty. May be 0." value={form.grace} onChange={(d) => set("grace", d)} error={show("grace")} />
                <DurationField label="Commit window (sealed bids)" value={form.commit} onChange={(d) => set("commit", d)} error={show("commit")} />
                <DurationField label="Reveal window" value={form.reveal} onChange={(d) => set("reveal", d)} error={show("reveal")} />
                <Input label="Late payment penalty" inputMode="decimal" value={form.latePenalty} onChange={(e) => set("latePenalty", e.target.value)} trailing="mUSDC" error={show("latePenalty")} hint="Flat amount; shared as dividend." />
                <Input label="No-reveal penalty" inputMode="decimal" value={form.noRevealPenalty} onChange={(e) => set("noRevealPenalty", e.target.value)} trailing="mUSDC" error={show("noRevealPenalty")} hint="Taken from collateral if a bidder commits but doesn't reveal." />
                <Input label={<>Winner security retention <InfoTip>{TERMS.retention}</InfoTip></>} inputMode="decimal" value={form.retention} onChange={(e) => set("retention", e.target.value)} trailing="% of payout" error={show("retention")} hint="Held until the cycle ends." />
              </div>
            </Card>
          )}

          {step === 3 && input && <Review input={input} invitees={invitees} balance={token.data?.balance} />}
        </motion.div>
      </AnimatePresence>

      <div className="mt-6 flex flex-col-reverse justify-between gap-3 sm:flex-row">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
          Back
        </Button>
        {step < 3 ? (
          <Button iconRight={<ArrowRight className="size-4" />} onClick={next}>
            Continue
          </Button>
        ) : !w.account ? (
          <Button icon={<Wallet className="size-4" />} onClick={() => w.connect()}>
            Connect wallet to deploy
          </Button>
        ) : (
          <Button size="lg" icon={<Rocket className="size-4" />} onClick={deploy} disabled={!input || (token.data !== undefined && input.organizerBond > token.data.balance)}>
            {input && input.organizerBond > 0n ? "Approve bond & deploy" : "Deploy group contract"}
          </Button>
        )}
      </div>
    </>
  );
}

function Choice({ active, onClick, icon, title, text }: { active: boolean; onClick: () => void; icon: ReactNode; title: string; text: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-start gap-3 rounded-card p-4 text-left transition-all hairline",
        active ? "border-primary/60 bg-primary/8 shadow-glow" : "bg-surface-2/50 hover:border-line-strong",
      )}
    >
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl", active ? "bg-primary/20 text-primary-soft" : "bg-surface-3 text-subtle")}>{icon}</span>
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-[13px] text-muted">{text}</span>
      </span>
    </button>
  );
}

function DurationField({ label, hint, value, onChange, error }: { label: string; hint?: string; value: Duration; onChange: (d: Duration) => void; error?: string }) {
  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      <div className="flex gap-2">
        <Input aria-label={`${label} amount`} inputMode="numeric" value={value.value} onChange={(e) => onChange({ ...value, value: e.target.value })} className="flex-1" />
        <Select aria-label={`${label} unit`} value={value.unit} onChange={(e) => onChange({ ...value, unit: e.target.value as DurationUnit })} className="w-32">
          {Object.keys(UNITS).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </Select>
      </div>
      <p className={cn("mt-1.5 text-[12.5px]", error ? "text-danger" : "text-subtle")}>{error ?? hint ?? "\u00a0"}</p>
    </div>
  );
}

function Review({ input, invitees, balance }: { input: CreateGroupInput; invitees: string[]; balance: bigint | undefined }) {
  const pot = BigInt(input.memberCount) * input.contributionAmount;
  const maxD = (pot * BigInt(input.maxDiscountBps)) / 10_000n;
  const sample = pot / 10n < maxD ? pot / 10n : maxD; // 10% of pot, capped at the max
  const p = previewRound({
    memberCount: input.memberCount,
    contributionAmount: input.contributionAmount,
    discount: sample,
    commissionBps: input.commissionBps,
    winnerRetentionBps: input.winnerRetentionBps,
  });
  const auctionRound = input.contributionWindow + input.gracePeriod + input.commitDuration + input.revealDuration;
  const finalRound = input.contributionWindow + input.gracePeriod;
  const cycle = auctionRound * (input.memberCount - 1) + finalRound;
  const segs = [
    { label: "Contribution", s: input.contributionWindow, cls: "bg-primary" },
    { label: "Grace", s: input.gracePeriod, cls: "bg-warning" },
    { label: "Commit", s: input.commitDuration, cls: "bg-primary-soft" },
    { label: "Reveal", s: input.revealDuration, cls: "bg-info" },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader title="Review every rule" subtitle="These are written into the contract and can never change." />
        <dl className="grid gap-x-6 sm:grid-cols-2">
          {[
            ["Name", input.name],
            ["Visibility", input.inviteOnly ? `Invite only (${invitees.length} invited)` : "Public"],
            ["Contribution", <Money key="c" value={input.contributionAmount} />],
            ["Members = rounds", String(input.memberCount)],
            ["Pot per round", <Money key="p" value={pot} />],
            ["Collateral per member", <Money key="col" value={input.collateralAmount} />],
            ["Your bond", <Money key="b" value={input.organizerBond} />],
            ["Max discount", `${formatBps(input.maxDiscountBps)} (${formatUSDC(maxD)} mUSDC)`],
            ["Commission", `${formatBps(input.commissionBps)} of discount`],
            ["Winner retention", formatBps(input.winnerRetentionBps)],
            ["Late penalty", <Money key="l" value={input.latePenalty} />],
            ["No-reveal penalty", <Money key="n" value={input.noRevealPenalty} />],
            ["Contribution window", formatSeconds(input.contributionWindow)],
            ["Grace period", formatSeconds(input.gracePeriod)],
            ["Commit window", formatSeconds(input.commitDuration)],
            ["Reveal window", formatSeconds(input.revealDuration)],
          ].map(([k, v]) => (
            <div key={k as string} className="flex items-center justify-between gap-3 border-b border-line/70 py-2.5 text-sm">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="space-y-5 lg:col-span-2">
        <Card glow>
          <CardHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-primary-soft" /> Example round</span>} subtitle={`If the winning bid is ${formatUSDC(sample, { digits: 0 })} mUSDC`} />
          <dl className="space-y-2 text-sm">
            <Line label="Pot" value={p.pot} />
            <Line label="Winning discount" value={-sample} />
            <Line label="Gross payout to winner" value={p.grossPayout} strong />
            <Line label={`Held as security (${formatBps(input.winnerRetentionBps)})`} value={-p.retained} muted />
            <Line label="Winner can withdraw now" value={p.claimable} strong tone="success" />
            <div className="my-2 border-t border-line" />
            <Line label={`Your commission (${formatBps(input.commissionBps)} of discount)`} value={p.commission} />
            <Line label="Dividend per member" value={p.dividendPerMember} tone="success" />
            <Line label="Each member pays next round" value={p.nextContribution} />
          </dl>
          <p className="mt-3 text-[12px] text-subtle">Same arithmetic as the contract, assuming everyone pays on time.</p>
        </Card>
        <Card>
          <CardHeader title="Timeline" subtitle={`Whole cycle about ${formatDuration(cycle)}`} />
          <div className="flex h-3 overflow-hidden rounded-full bg-surface-3">
            {segs.map((s) => s.s > 0 && <div key={s.label} className={s.cls} style={{ width: `${(s.s / auctionRound) * 100}%` }} title={s.label} />)}
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2 text-[12px] text-muted">
            {segs.map((s) => (
              <li key={s.label} className="flex items-center gap-2">
                <span className={cn("size-2 rounded-full", s.cls)} /> {s.label} · {formatSeconds(s.s)}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12.5px] text-muted">
            {input.memberCount - 1} auction rounds of {formatDuration(auctionRound)}, then a final round of {formatDuration(finalRound)} with no auction.
          </p>
        </Card>
        {input.organizerBond > 0n && balance !== undefined && balance < input.organizerBond && (
          <Card className="border-warning/40">
            <p className="text-sm">You need {formatUSDC(input.organizerBond)} mUSDC for the bond, but you have {formatUSDC(balance)}.</p>
            <div className="mt-3">
              <FaucetButton />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function Line({ label, value, strong, muted, tone }: { label: string; value: bigint; strong?: boolean; muted?: boolean; tone?: "success" }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={cn(muted ? "text-subtle" : "text-muted")}>{label}</dt>
      <dd className={cn("num", strong && "font-semibold", tone === "success" && "text-success", muted && "text-subtle")}>{formatUSDC(value, { signed: value < 0n })}</dd>
    </div>
  );
}

function CreatedPanel({ address, name, onAnother }: { address: string; name: string; onAnother: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = explorerAddress(address);
  const link = `${window.location.origin}/app/groups/${address}`;
  return (
    <div className="mx-auto max-w-xl py-10 text-center">
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="mx-auto grid size-16 place-items-center rounded-full bg-success/15 text-success ring-1 ring-success/40">
        <Check className="size-8" />
      </motion.div>
      <h1 className="mt-6 text-2xl font-semibold">{name} is live</h1>
      <p className="mt-2 text-muted">Its rules are now fixed on-chain. Share the link so members can join.</p>
      <Card className="mt-8 text-left" padding="sm">
        <p className="text-[12px] text-subtle">Group contract</p>
        <p className="num mt-1 break-all text-sm" data-testid="created-address">
          {address}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {copied ? "Copied" : "Copy invite link"}
          </Button>
          {url && (
            <Button size="sm" variant="secondary" href={url} icon={<ExternalLink className="size-3.5" />}>
              View on explorer
            </Button>
          )}
        </div>
      </Card>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Button to={`/app/groups/${address}`}>Open group</Button>
        <Button variant="ghost" onClick={onAnother}>
          Create another
        </Button>
      </div>
    </div>
  );
}
