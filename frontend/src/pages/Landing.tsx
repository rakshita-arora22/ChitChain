import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  Code2,
  Eye,
  FileCode2,
  Gavel,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
  Users,
  XCircle,
} from "lucide-react";
import { HeroVisual } from "../components/landing/HeroVisual";
import { Logo } from "../components/layout/Logo";
import { Button } from "../components/ui";
import { TARGET_CHAIN, explorerAddress } from "../config/chains";
import { DEPLOYMENT } from "../config/contracts";
import { cn } from "../lib/cn";

const GITHUB = (import.meta.env.VITE_GITHUB_URL as string | undefined) || "https://github.com";
const src = (path: string) => `${GITHUB}/blob/main/${path}`;

function Reveal({ children, delay = 0, className, as = "div" }: { children: ReactNode; delay?: number; className?: string; as?: "div" | "li" }) {
  const reduce = useReducedMotion();
  const M = as === "li" ? motion.li : motion.div;
  return (
    <M
      className={className}
      initial={reduce ? false : { opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.55, delay, ease: [0.21, 0.6, 0.35, 1] }}
    >
      {children}
    </M>
  );
}

function SectionTitle({ kicker, title, text }: { kicker: string; title: string; text?: string }) {
  return (
    <Reveal className="mx-auto mb-12 max-w-2xl text-center">
      <p className="text-[13px] font-semibold tracking-wider text-primary-soft uppercase">{kicker}</p>
      <h2 className="mt-3 text-3xl font-semibold sm:text-[40px] sm:leading-[1.1]">{title}</h2>
      {text && <p className="mt-4 text-[16px] text-muted">{text}</p>}
    </Reveal>
  );
}

export function LandingPage() {
  return (
    <div className="ambient min-h-dvh overflow-x-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="glass sticky top-0 z-40 border-b border-line/60">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5" aria-label="Main">
          <a href="#top" aria-label="ChitChain home">
            <Logo />
          </a>
          <div className="hidden items-center gap-7 text-sm text-muted md:flex">
            <a href="#how" className="hover:text-text">How it works</a>
            <a href="#auctions" className="hover:text-text">Auctions</a>
            <a href="#protection" className="hover:text-text">Protection</a>
            <a href="#transparency" className="hover:text-text">Transparency</a>
          </div>
          <Button size="sm" to="/app">
            Launch App
          </Button>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section id="top" className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-16 pb-24 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div>
            <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-[12.5px] font-medium text-primary-soft ring-1 ring-primary/25">
              <Sparkles className="size-3.5" /> Chit funds, rebuilt on smart contracts
            </motion.p>
            <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-6 text-[44px] leading-[1.02] font-semibold tracking-tight sm:text-[64px]">
              Savings, <span className="bg-gradient-to-r from-primary-soft via-primary to-success bg-clip-text text-transparent">Without Blind Trust.</span>
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 }} className="mt-6 max-w-xl text-[17px] leading-relaxed text-muted">
              A transparent financial ecosystem where every contribution, auction and payout is secured by smart contracts.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }} className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button size="lg" to="/app" iconRight={<ArrowRight className="size-4" />}>
                Launch App
              </Button>
              <a href="#how" className="inline-flex h-12 items-center justify-center rounded-control px-6 text-[15px] font-medium text-text hairline transition-colors hover:bg-surface-2">
                Explore How It Works
              </a>
            </motion.div>
            <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="mt-12 grid max-w-md grid-cols-3 gap-6">
              {[
                ["0", "admin keys"],
                ["168", "contract tests"],
                ["99.75%", "line coverage"],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="num text-2xl font-semibold">{v}</dd>
                  <dd className="mt-0.5 text-[12.5px] text-subtle">{l}</dd>
                </div>
              ))}
            </motion.dl>
          </div>
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1, duration: 0.6 }}>
            <HeroVisual />
          </motion.div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24">
          <SectionTitle kicker="How ChitChain works" title="A chit fund in four steps" text="The same savings circle millions of Indian households use, with the trusted middleman replaced by public code." />
          <ol className="grid gap-4 md:grid-cols-4">
            {[
              { icon: Users, t: "Pool together", d: "N members each put in the same amount every round. The organizer sets the rules once; they can never change." },
              { icon: Gavel, t: "Bid in secret", d: "Each round, members who need money early bid a discount in a sealed-bid auction. Nobody sees amounts until the reveal." },
              { icon: Banknote, t: "Winner takes the pot", d: "The highest discount wins the pot early. The discount is shared by everyone as credit on their next payment." },
              { icon: BadgeCheck, t: "Everyone wins once", d: "After N rounds every member has received a pot once. Collateral comes back; defaults were covered automatically." },
            ].map((s, i) => (
              <Reveal key={s.t} delay={i * 0.06} as="li" className="h-full">
                <div className="h-full rounded-card bg-surface p-6 hairline shadow-card">
                  <div className="flex items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-xl bg-primary/12 text-primary-soft">
                      <s.icon className="size-5" />
                    </span>
                    <span className="num text-sm text-subtle">0{i + 1}</span>
                  </div>
                  <h3 className="mt-5 text-[17px] font-semibold">{s.t}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{s.d}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </section>

        {/* Comparison */}
        <section className="mx-auto max-w-5xl px-5 py-16">
          <SectionTitle kicker="Why on-chain" title="Traditional chit funds vs ChitChain" />
          <Reveal>
            <div className="overflow-x-auto rounded-card hairline">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Comparison of traditional chit funds and ChitChain</caption>
                <thead>
                  <tr className="border-b border-line bg-surface-2/60 text-left">
                    <th scope="col" className="px-5 py-4 font-medium text-subtle">&nbsp;</th>
                    <th scope="col" className="px-5 py-4 font-semibold text-muted">Traditional</th>
                    <th scope="col" className="px-5 py-4 font-semibold text-primary-soft">ChitChain</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Who holds the money", "The foreman's bank account", "A smart contract nobody can withdraw from"],
                    ["Auctions", "Open bidding, easy to influence", "Sealed commit–reveal bids, verified on-chain"],
                    ["Winner selection", "Announced by the foreman", "Highest revealed discount, decided by code"],
                    ["When someone defaults", "Disputes, delays, foreman's discretion", "Automatic: collateral → security → bond"],
                    ["Records", "A ledger only the foreman keeps", "Every payment is a public event"],
                    ["Organizer's power", "Broad and hard to check", "Cannot move funds, change rules or pick winners"],
                    ["Settlement", "Whenever the foreman gets to it", "Anyone can settle once the round ends"],
                  ].map(([k, a, b]) => (
                    <tr key={k} className="border-b border-line/60 last:border-0">
                      <th scope="row" className="px-5 py-4 text-left font-medium">{k}</th>
                      <td className="px-5 py-4 text-muted">
                        <span className="flex gap-2"><XCircle className="mt-0.5 size-4 shrink-0 text-danger/70" aria-hidden /> {a}</span>
                      </td>
                      <td className="px-5 py-4">
                        <span className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> {b}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Reveal>
        </section>

        {/* Features */}
        <section className="mx-auto max-w-6xl px-5 py-24">
          <SectionTitle kicker="Core features" title="Built like financial infrastructure" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Lock, t: "Sealed-bid auctions", d: "Commit a hash, reveal later. Bids are bound to the member, group, chain and round, so they can't be replayed." },
              { icon: ShieldCheck, t: "Collateral & default protection", d: "Every seat is backed by a deposit. Missed dues are recovered automatically, in a fixed order." },
              { icon: Sparkles, t: "Automatic dividends", d: "The winning discount, minus a capped commission, is credited to every member against their next payment." },
              { icon: Unlock, t: "Permissionless settlement", d: "When a round ends, anyone can settle it. No organizer can stall a payout." },
              { icon: Banknote, t: "Pull payments", d: "Payouts and refunds collect in your balance; you withdraw them. No loops that send tokens, no stuck transfers." },
              { icon: Eye, t: "Radical transparency", d: "Every contribution, bid, penalty and payout is an on-chain event, browsable without a wallet." },
            ].map((f, i) => (
              <Reveal key={f.t} delay={(i % 3) * 0.06}>
                <div className="group h-full rounded-card bg-surface p-6 hairline shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong">
                  <span className="grid size-10 place-items-center rounded-xl bg-surface-3 text-primary-soft transition-colors group-hover:bg-primary/15">
                    <f.icon className="size-5" />
                  </span>
                  <h3 className="mt-5 text-[16px] font-semibold">{f.t}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{f.d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Auctions */}
        <section id="auctions" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24">
          <SectionTitle kicker="How sealed-bid auctions work" title="Nobody sees your bid until it's too late to react" text="Commit–reveal stops last-second sniping and collusion: during bidding, the chain holds only fingerprints." />
          <AuctionDiagram />
        </section>

        {/* Protection */}
        <section id="protection" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <Reveal>
                <p className="text-[13px] font-semibold tracking-wider text-primary-soft uppercase">Collateral and default protection</p>
                <h2 className="mt-3 text-3xl font-semibold sm:text-[40px] sm:leading-[1.1]">When someone stops paying, the pot still fills</h2>
                <p className="mt-4 text-[16px] text-muted">Missed dues are recovered at settlement through a fixed waterfall. A default is permanent: the member can still pay, but can never bid again.</p>
              </Reveal>
              <Reveal delay={0.1}>
                <ul className="mt-8 space-y-3 text-[14px] text-muted">
                  <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> Winners keep part of their payout locked as security until the cycle ends</li>
                  <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> Debt is repaid first from any later payout</li>
                  <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> Recovered debt is shared among members who never defaulted</li>
                </ul>
              </Reveal>
            </div>
            <Waterfall />
          </div>
        </section>

        {/* Transparency */}
        <section id="transparency" className="mx-auto max-w-5xl scroll-mt-20 px-5 py-24">
          <SectionTitle kicker="Blockchain transparency" title="Read the code that holds the money" text="Three contracts, no owner, no upgrade path. The test suite runs every rule, including everything the organizer can't do." />
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { name: "ChitGroup.sol", what: "One chit fund: membership, contributions, auctions, settlement, defaults, payouts.", path: "contracts/contracts/ChitGroup.sol", key: "ChitGroupImplementation" as const },
              { name: "ChitFactory.sol", what: "Deploys each group as a minimal-proxy clone and indexes groups by organizer and member.", path: "contracts/contracts/ChitFactory.sol", key: "ChitFactory" as const },
              { name: "MockUSDC.sol", what: "The 6-decimal test stablecoin, with a public hourly faucet.", path: "contracts/contracts/MockUSDC.sol", key: "MockUSDC" as const },
            ].map((c, i) => {
              const deployed = DEPLOYMENT?.contracts[c.key]?.address;
              const url = deployed ? explorerAddress(deployed) : null;
              return (
                <Reveal key={c.name} delay={i * 0.06}>
                  <div className="flex h-full flex-col rounded-card bg-surface p-6 hairline shadow-card">
                    <FileCode2 className="size-5 text-primary-soft" />
                    <h3 className="num mt-4 font-semibold">{c.name}</h3>
                    <p className="mt-2 flex-1 text-[14px] text-muted">{c.what}</p>
                    <div className="mt-5 flex flex-wrap gap-3 text-[13px]">
                      <a href={src(c.path)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-primary-soft hover:underline">
                        <Code2 className="size-3.5" /> Source
                      </a>
                      {url && (
                        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-primary-soft hover:underline">
                          <BadgeCheck className="size-3.5" /> On {TARGET_CHAIN.shortName}
                        </a>
                      )}
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
          <Reveal>
            <p className="mt-6 text-center text-[13px] text-subtle">
              Tests and coverage:{" "}
              <a href={src("docs/testing.md")} target="_blank" rel="noreferrer" className="text-primary-soft hover:underline">
                docs/testing.md
              </a>
            </p>
          </Reveal>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-5 pb-24">
          <Reveal>
            <div className="relative overflow-hidden rounded-[28px] bg-surface p-10 text-center hairline shadow-raised sm:p-16">
              <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 size-96 -translate-x-1/2 rounded-full bg-primary/20 blur-3xl" />
              <Layers className="relative mx-auto size-8 text-primary-soft" />
              <h2 className="relative mt-5 text-3xl font-semibold sm:text-[40px]">Start a circle your members can verify</h2>
              <p className="relative mx-auto mt-4 max-w-xl text-muted">Browse live groups without a wallet, or deploy your own chit fund in four steps.</p>
              <div className="relative mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Button size="lg" to="/app/explore" iconRight={<ArrowRight className="size-4" />}>
                  Explore groups
                </Button>
                <Button size="lg" variant="secondary" to="/app/create">
                  Create a group
                </Button>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 md:flex-row md:items-start md:justify-between">
          <div className="max-w-md">
            <Logo />
            <p className="mt-3 text-[13px] leading-relaxed text-subtle">
              Testnet prototype built for the IIT Hyderabad Elan &amp; nVision 2027 blockchain hackathon. mUSDC has no value. This is not financial advice. Real chit funds in India must be registered under the Chit Funds Act, 1982; ChitChain is positioned as transparency infrastructure for registered operators.
            </p>
          </div>
          <div className="flex gap-10 text-[13px]">
            <ul className="space-y-2">
              <li className="font-medium text-muted">Project</li>
              <li>
                <a href={GITHUB} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-subtle hover:text-text">
                  <Code2 className="size-3.5" /> GitHub
                </a>
              </li>
              <li>
                <a href={src("contracts/contracts")} target="_blank" rel="noreferrer" className="text-subtle hover:text-text">Contracts</a>
              </li>
              <li>
                <a href={src("README.md")} target="_blank" rel="noreferrer" className="text-subtle hover:text-text">README</a>
              </li>
            </ul>
            <ul className="space-y-2">
              <li className="font-medium text-muted">App</li>
              <li><a href="/app/explore" className="text-subtle hover:text-text">Explore</a></li>
              <li><a href="/app/create" className="text-subtle hover:text-text">Create</a></li>
              <li><a href="/app/auctions" className="text-subtle hover:text-text">Auctions</a></li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}

function AuctionDiagram() {
  const reduce = useReducedMotion();
  const steps = [
    { icon: Lock, t: "Commit", d: "Your browser hashes (discount, secret, you, group, chain, round). Only that 32-byte fingerprint goes on-chain.", chip: "0x9f3c…e1a7", tone: "primary" },
    { icon: Unlock, t: "Reveal", d: "After bidding closes, you publish the discount and secret. The contract recomputes the hash; any mismatch is rejected.", chip: "420.00 + secret", tone: "info" },
    { icon: Gavel, t: "Settle", d: "Highest discount wins; ties go to the earliest commitment. Commit without revealing and a penalty is taken from your collateral.", chip: "Winner: 0x3c44…93bc", tone: "success" },
  ];
  return (
    <div className="relative grid gap-4 md:grid-cols-3">
      <div aria-hidden className="absolute top-12 right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-primary/60 via-info/60 to-success/60 md:block" />
      {steps.map((s, i) => (
        <Reveal key={s.t} delay={i * 0.18}>
          <div className="relative h-full rounded-card bg-surface p-6 text-center hairline shadow-card">
            <motion.span
              className={cn(
                "relative mx-auto grid size-16 place-items-center rounded-full ring-1",
                s.tone === "primary" && "bg-primary/12 text-primary-soft ring-primary/40",
                s.tone === "info" && "bg-info/12 text-info ring-info/40",
                s.tone === "success" && "bg-success/12 text-success ring-success/40",
              )}
              initial={reduce ? false : { scale: 0.6 }}
              whileInView={{ scale: 1 }}
              viewport={{ once: true }}
              transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.1 + i * 0.18 }}
            >
              <s.icon className="size-6" />
            </motion.span>
            <p className="num mt-2 text-[12px] text-subtle">Step {i + 1}</p>
            <h3 className="mt-1 text-lg font-semibold">{s.t}</h3>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">{s.d}</p>
            <span className="num mt-4 inline-block rounded-lg bg-bg-deep/70 px-3 py-1.5 text-[12px] text-muted hairline">{s.chip}</span>
          </div>
        </Reveal>
      ))}
    </div>
  );
}

function Waterfall() {
  const layers = [
    { t: "1. Member's own collateral", d: "Dues first, then the late penalty", w: "100%", cls: "bg-viz-1" },
    { t: "2. Retained winner security", d: "If they already won a round", w: "82%", cls: "bg-viz-2" },
    { t: "3. Organizer's bond", d: "Covers dues only, never penalties", w: "64%", cls: "bg-viz-4" },
    { t: "4. Debt and shortfall", d: "Recorded; repaid first from any later payout", w: "46%", cls: "bg-danger" },
  ];
  return (
    <div className="rounded-card bg-surface p-6 hairline shadow-card sm:p-8">
      <p className="text-[13px] font-medium text-muted">Recovery waterfall</p>
      <ol className="mt-5 space-y-4">
        {layers.map((l, i) => (
          <Reveal key={l.t} delay={i * 0.12} as="li">
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[14px] font-medium">{l.t}</span>
                <span className="text-[12px] text-subtle">{l.d}</span>
              </div>
              <div className="mt-2 h-2.5 rounded-full bg-surface-3">
                <motion.div className={cn("h-full rounded-full", l.cls)} initial={{ width: 0 }} whileInView={{ width: l.w }} viewport={{ once: true }} transition={{ duration: 0.8, delay: 0.15 + i * 0.12 }} />
              </div>
            </div>
          </Reveal>
        ))}
      </ol>
    </div>
  );
}
