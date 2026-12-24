import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEMO_MODE } from "../settings";
import { DemoDataSource } from "./demo";
import { LiveDataSource } from "./live";
import type { ChitDataSource } from "./types";

const DataContext = createContext<ChitDataSource | null>(null);

/**
 * Chooses the data source once, at startup: live contracts, or (demo mode)
 * simulated sample data. The two are never mixed; switching reloads the app.
 */
export function DataSourceProvider({ children }: { children: ReactNode }) {
  const source = useMemo<ChitDataSource>(() => (DEMO_MODE ? new DemoDataSource() : new LiveDataSource()), []);
  return <DataContext.Provider value={source}>{children}</DataContext.Provider>;
}

export function useDataSource(): ChitDataSource {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useDataSource outside DataSourceProvider");
  return ctx;
}
