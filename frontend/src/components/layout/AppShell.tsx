import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Menu, X } from "lucide-react";
import { TARGET_CHAIN } from "../../config/chains";
import { DEPLOYMENT } from "../../config/contracts";
import { cn } from "../../lib/cn";
import { useWallet } from "../../web3/wallet";
import { DEMO_MODE, setDemoMode } from "../../settings";
import { FlaskConical } from "lucide-react";
import { Button } from "../ui";
import { Logo } from "./Logo";
import { Sidebar } from "./Sidebar";

const COLLAPSE_KEY = "chitchain:sidebar-collapsed";

export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const w = useWallet();

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [collapsed]);
  useEffect(() => setDrawer(false), [location.pathname]);

  return (
    <div className="ambient flex min-h-dvh">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-bg/60 backdrop-blur transition-[width] duration-200 lg:block",
          collapsed ? "w-[76px]" : "w-[264px]",
        )}
      >
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.div className="absolute inset-0 bg-bg-deep/70" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
            <motion.aside
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ type: "spring", stiffness: 400, damping: 40 }}
              className="absolute inset-y-0 left-0 w-[280px] border-r border-line bg-bg"
            >
              <button onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute top-4 right-3 rounded-lg p-1.5 text-subtle hover:text-text">
                <X className="size-5" />
              </button>
              <Sidebar collapsed={false} onNavigate={() => setDrawer(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/80 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-lg p-1.5 text-muted hover:text-text">
            <Menu className="size-5" />
          </button>
          <Logo />
          <span className="w-8" />
        </header>

        {DEMO_MODE && (
          <div role="status" className="sticky top-14 z-20 border-b border-warning/40 bg-warning/12 backdrop-blur lg:top-0">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-8">
              <p className="flex items-center gap-2 text-sm font-medium text-warning">
                <FlaskConical className="size-4 shrink-0" /> Demo data — not on-chain
                <span className="hidden font-normal text-muted sm:inline">· sample groups, transactions disabled</span>
              </p>
              <button onClick={() => setDemoMode(false)} className="text-[12.5px] font-medium text-text underline-offset-2 hover:underline">
                Exit demo
              </button>
            </div>
          </div>
        )}
        {w.wrongNetwork && (
          <div role="alert" className="sticky top-14 z-20 border-b border-danger/30 bg-danger/10 backdrop-blur lg:top-0">
            <div className="mx-auto flex max-w-7xl flex-col items-start gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <p className="flex items-center gap-2 text-sm">
                <AlertTriangle className="size-4 shrink-0 text-danger" />
                <span>
                  Your wallet is on the wrong network. ChitChain runs on <strong>{TARGET_CHAIN.name}</strong> (chain {TARGET_CHAIN.id}). Transactions are disabled until you switch.
                </span>
              </p>
              <Button size="sm" onClick={() => w.switchNetwork()}>
                Switch to {TARGET_CHAIN.name}
              </Button>
            </div>
          </div>
        )}
        {w.error && (
          <div role="alert" className="border-b border-warning/30 bg-warning/10">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-8">
              <span>{w.error}</span>
              <button onClick={w.clearError} className="text-[12px] text-muted hover:text-text">
                Dismiss
              </button>
            </div>
          </div>
        )}
        {!DEPLOYMENT && !DEMO_MODE && (
          <div className="border-b border-info/30 bg-info/10">
            <p className="mx-auto max-w-7xl px-4 py-2.5 text-sm sm:px-8">
              The contracts aren't deployed on {TARGET_CHAIN.name} yet. Run them locally (see the README), or turn on demo mode in Settings to look around with sample data.
            </p>
          </div>
        )}

        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
