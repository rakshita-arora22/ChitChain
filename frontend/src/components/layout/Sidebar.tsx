import { NavLink } from "react-router";
import {
  Bell,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  Gavel,
  LayoutDashboard,
  LineChart,
  PlusCircle,
  ReceiptText,
  Settings,
  Users,
} from "lucide-react";
import { cn } from "../../lib/cn";
import { Logo } from "./Logo";
import { WalletPanel } from "./WalletPanel";
import { useNotifications } from "../../data/hooks";
import { useChainNow } from "../../web3/clock";
import { useWallet } from "../../web3/wallet";

export const NAV = [
  { to: "/app", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/app/explore", label: "Explore Groups", icon: Compass },
  { to: "/app/my-groups", label: "My Groups", icon: Users },
  { to: "/app/create", label: "Create Group", icon: PlusCircle },
  { to: "/app/auctions", label: "Auctions", icon: Gavel },
  { to: "/app/transactions", label: "Transactions", icon: ReceiptText },
  { to: "/app/analytics", label: "Analytics", icon: LineChart },
  { to: "/app/notifications", label: "Notifications", icon: Bell },
  { to: "/app/settings", label: "Settings", icon: Settings },
] as const;

export function Sidebar({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const { account } = useWallet();
  const now = useChainNow(15_000);
  const { unread } = useNotifications(account, now);
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "justify-between px-5")}>
        <NavLink to="/" aria-label="ChitChain home" onClick={onNavigate}>
          <Logo collapsed={collapsed} />
        </NavLink>
        {onToggle && !collapsed && (
          <button onClick={onToggle} aria-label="Collapse sidebar" className="rounded-lg p-1.5 text-subtle transition-colors hover:bg-surface-2 hover:text-text">
            <ChevronsLeft className="size-4" />
          </button>
        )}
      </div>
      <nav aria-label="Main" className={cn("mt-2 flex-1 space-y-0.5 overflow-y-auto", collapsed ? "px-2.5" : "px-3")}>
        {NAV.map(({ to, label, icon: Icon, ...rest }) => (
          <NavLink
            key={to}
            to={to}
            end={"end" in rest}
            onClick={onNavigate}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              cn(
                "group relative flex items-center gap-3 rounded-xl text-sm font-medium transition-colors",
                collapsed ? "size-10 justify-center" : "h-10 px-3",
                isActive ? "bg-primary/12 text-text" : "text-muted hover:bg-surface-2 hover:text-text",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-primary" aria-hidden />}
                <Icon className={cn("size-[18px] shrink-0", isActive ? "text-primary-soft" : "text-subtle group-hover:text-muted")} aria-hidden />
                {!collapsed && <span className="truncate">{label}</span>}
                {to === "/app/notifications" && unread > 0 && (
                  <span
                    aria-label={`${unread} unread`}
                    className={cn("num grid min-w-5 place-items-center rounded-full bg-primary-strong px-1.5 text-[11px] font-semibold text-white", collapsed ? "absolute top-1 right-1 h-4 min-w-4 px-1 text-[10px]" : "ml-auto h-5")}
                  >
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className={cn("space-y-3 pb-4", collapsed ? "flex flex-col items-center px-2" : "px-3")}>
        {onToggle && collapsed && (
          <button onClick={onToggle} aria-label="Expand sidebar" className="rounded-lg p-2 text-subtle transition-colors hover:bg-surface-2 hover:text-text">
            <ChevronsRight className="size-4" />
          </button>
        )}
        <WalletPanel collapsed={collapsed} />
      </div>
    </div>
  );
}
