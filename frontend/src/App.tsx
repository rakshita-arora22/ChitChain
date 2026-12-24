import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { AppShell } from "./components/layout/AppShell";
import { Skeleton } from "./components/ui";
import { LandingPage } from "./pages/Landing";
import { NotFoundPage } from "./pages/Placeholders";

// App screens load on demand, so the landing page doesn't download charts and every screen up front.
const page = <T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T) =>
  lazy(() => load().then((m) => ({ default: m[name] as React.ComponentType })));
const OverviewPage = page(() => import("./pages/Overview"), "OverviewPage");
const ExplorePage = page(() => import("./pages/Explore"), "ExplorePage");
const MyGroupsPage = page(() => import("./pages/MyGroups"), "MyGroupsPage");
const GroupDetailsPage = page(() => import("./pages/GroupDetails"), "GroupDetailsPage");
const AuctionRoomPage = page(() => import("./pages/AuctionRoom"), "AuctionRoomPage");
const CreateGroupPage = page(() => import("./pages/CreateGroup"), "CreateGroupPage");
const AuctionsPage = page(() => import("./pages/Auctions"), "AuctionsPage");
const TransactionsPage = page(() => import("./pages/Transactions"), "TransactionsPage");
const AnalyticsPage = page(() => import("./pages/Analytics"), "AnalyticsPage");
const NotificationsPage = page(() => import("./pages/Notifications"), "NotificationsPage");
const SettingsPage = page(() => import("./pages/Settings"), "SettingsPage");

const fallback = (
  <div aria-busy="true" aria-label="Loading" className="space-y-4">
    <Skeleton className="h-9 w-56" />
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-64 w-full" />
  </div>
);
const L = (el: ReactNode) => <Suspense fallback={fallback}>{el}</Suspense>;

const router = createBrowserRouter([
  { path: "/", element: <LandingPage /> },
  {
    path: "/app",
    element: <AppShell />,
    children: [
      { index: true, element: L(<OverviewPage />) },
      { path: "explore", element: L(<ExplorePage />) },
      { path: "my-groups", element: L(<MyGroupsPage />) },
      { path: "groups/:address", element: L(<GroupDetailsPage />) },
      { path: "groups/:address/auction", element: L(<AuctionRoomPage />) },
      { path: "create", element: L(<CreateGroupPage />) },
      { path: "auctions", element: L(<AuctionsPage />) },
      { path: "transactions", element: L(<TransactionsPage />) },
      { path: "analytics", element: L(<AnalyticsPage />) },
      { path: "notifications", element: L(<NotificationsPage />) },
      { path: "settings", element: L(<SettingsPage />) },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
