import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const DEMO_KEY = "chitchain:demo-mode";
const MOTION_KEY = "chitchain:reduce-motion";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Demo mode is decided once, at startup, so live and demo data can never be
 * mixed on screen: switching reloads the app. Off by default. `?demo=1` or
 * `?demo=0` in the URL switches it (handy for a shared link).
 */
export const DEMO_MODE: boolean = (() => {
  if (typeof window === "undefined") return false;
  const q = new URLSearchParams(window.location.search).get("demo");
  if (q === "1") write(DEMO_KEY, "1");
  if (q === "0") write(DEMO_KEY, null);
  return read(DEMO_KEY) === "1";
})();

export function setDemoMode(on: boolean) {
  write(DEMO_KEY, on ? "1" : null);
  const url = new URL(window.location.href);
  url.searchParams.delete("demo");
  window.location.replace(url.toString());
}

interface Settings {
  demo: boolean;
  reduceMotion: boolean;
  setReduceMotion(v: boolean): void;
}

const SettingsContext = createContext<Settings>({ demo: false, reduceMotion: false, setReduceMotion: () => {} });

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [reduceMotion, setRM] = useState(() => read(MOTION_KEY) === "1");
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", reduceMotion);
  }, [reduceMotion]);
  const setReduceMotion = useCallback((v: boolean) => {
    write(MOTION_KEY, v ? "1" : null);
    setRM(v);
  }, []);
  const value = useMemo(() => ({ demo: DEMO_MODE, reduceMotion, setReduceMotion }), [reduceMotion, setReduceMotion]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  return useContext(SettingsContext);
}
