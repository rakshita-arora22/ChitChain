import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BrowserProvider, getAddress, type JsonRpcSigner } from "ethers";
import { TARGET_CHAIN, addChainParams } from "../config/chains";
import { isUserRejection } from "./errors";
import { DEMO_MODE } from "../settings";
import { DEMO_ACCOUNT } from "../data/demo";

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
  isMetaMask?: boolean;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export type WalletStatus = "unavailable" | "disconnected" | "connecting" | "connected";

export interface WalletState {
  status: WalletStatus;
  account: string | null;
  chainId: number | null;
  /** Connected but on a chain other than the target. */
  wrongNetwork: boolean;
  connect(): Promise<void>;
  disconnect(): void;
  switchNetwork(): Promise<void>;
  /** Signer for the connected account; throws if not connected or on the wrong chain. */
  getSigner(): Promise<JsonRpcSigner>;
  error: string | null;
  clearError(): void;
}

const WalletContext = createContext<WalletState | null>(null);
const DISCONNECTED_KEY = "chitchain:wallet-disconnected";

function storage(fn: (s: Storage) => void) {
  try {
    fn(localStorage);
  } catch {
    /* storage unavailable */
  }
}

/** Demo mode: a fixed, read-only "you" so every screen has data. No wallet is touched. */
const DEMO_WALLET: WalletState = {
  status: "connected",
  account: DEMO_ACCOUNT,
  chainId: TARGET_CHAIN.id,
  wrongNetwork: false,
  connect: async () => {},
  disconnect: () => {},
  switchNetwork: async () => {},
  getSigner: async () => {
    throw new Error("Demo mode is read-only");
  },
  error: null,
  clearError: () => {},
};

export function WalletProvider({ children }: { children: ReactNode }) {
  if (DEMO_MODE) return <WalletContext.Provider value={DEMO_WALLET}>{children}</WalletContext.Provider>;
  return <LiveWalletProvider>{children}</LiveWalletProvider>;
}

function LiveWalletProvider({ children }: { children: ReactNode }) {
  const eth = typeof window !== "undefined" ? window.ethereum : undefined;
  const [status, setStatus] = useState<WalletStatus>(eth ? "disconnected" : "unavailable");
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const providerRef = useRef<BrowserProvider | null>(null);

  const browser = useCallback(() => {
    if (!eth) throw new Error("No wallet installed");
    // "any": tolerate chain switches without ethers throwing "network changed".
    if (!providerRef.current) providerRef.current = new BrowserProvider(eth, "any");
    return providerRef.current;
  }, [eth]);

  const applyAccounts = useCallback((accounts: unknown) => {
    const list = Array.isArray(accounts) ? (accounts as string[]) : [];
    if (list.length === 0) {
      setAccount(null);
      setStatus("disconnected");
    } else {
      setAccount(getAddress(list[0]));
      setStatus("connected");
    }
  }, []);

  // Restore a previous session silently (eth_accounts never prompts).
  useEffect(() => {
    if (!eth) return;
    let cancelled = false;
    (async () => {
      try {
        const id = (await eth.request({ method: "eth_chainId" })) as string;
        if (!cancelled) setChainId(Number.parseInt(id, 16));
        let skip = false;
        storage((s) => (skip = s.getItem(DISCONNECTED_KEY) === "1"));
        if (skip) return;
        const accounts = await eth.request({ method: "eth_accounts" });
        if (!cancelled) applyAccounts(accounts);
      } catch {
        /* wallet locked or unavailable: stay disconnected */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eth, applyAccounts]);

  useEffect(() => {
    if (!eth?.on) return;
    const onAccounts = (accounts: unknown) => {
      let skip = false;
      storage((s) => (skip = s.getItem(DISCONNECTED_KEY) === "1"));
      if (!skip) applyAccounts(accounts);
    };
    const onChain = (id: unknown) => {
      providerRef.current = null; // fresh provider for the new chain
      setChainId(Number.parseInt(String(id), 16));
    };
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [eth, applyAccounts]);

  const connect = useCallback(async () => {
    if (!eth) {
      setError("No wallet found. Install MetaMask to sign transactions; you can still browse without one.");
      return;
    }
    setError(null);
    setStatus("connecting");
    try {
      const accounts = await eth.request({ method: "eth_requestAccounts" });
      storage((s) => s.removeItem(DISCONNECTED_KEY));
      applyAccounts(accounts);
      const id = (await eth.request({ method: "eth_chainId" })) as string;
      setChainId(Number.parseInt(id, 16));
    } catch (err) {
      setStatus("disconnected");
      if (!isUserRejection(err)) setError("Couldn't connect to your wallet. Unlock it and try again.");
    }
  }, [eth, applyAccounts]);

  const disconnect = useCallback(() => {
    // Wallets don't support programmatic disconnect; forget the session locally.
    storage((s) => s.setItem(DISCONNECTED_KEY, "1"));
    setAccount(null);
    setStatus(eth ? "disconnected" : "unavailable");
  }, [eth]);

  const switchNetwork = useCallback(async () => {
    if (!eth) return;
    setError(null);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: TARGET_CHAIN.hexId }] });
    } catch (err) {
      const code = (err as { code?: number; data?: { originalError?: { code?: number } } })?.code;
      const nested = (err as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
      if (code === 4902 || nested === 4902 || code === -32603) {
        try {
          await eth.request({ method: "wallet_addEthereumChain", params: [addChainParams()] });
          return;
        } catch (addErr) {
          if (!isUserRejection(addErr)) setError(`Couldn't add ${TARGET_CHAIN.name} to your wallet. Add it manually (chain ID ${TARGET_CHAIN.id}).`);
          return;
        }
      }
      if (!isUserRejection(err)) setError(`Couldn't switch to ${TARGET_CHAIN.name}. Switch networks in your wallet.`);
    }
  }, [eth]);

  const wrongNetwork = status === "connected" && chainId !== null && chainId !== TARGET_CHAIN.id;

  const getSigner = useCallback(async () => {
    if (status !== "connected" || !account) throw new Error("Wallet not connected");
    if (wrongNetwork) throw new Error(`Switch to ${TARGET_CHAIN.name} first`);
    return browser().getSigner(account);
  }, [status, account, wrongNetwork, browser]);

  const value = useMemo<WalletState>(
    () => ({
      status,
      account,
      chainId,
      wrongNetwork,
      connect,
      disconnect,
      switchNetwork,
      getSigner,
      error,
      clearError: () => setError(null),
    }),
    [status, account, chainId, wrongNetwork, connect, disconnect, switchNetwork, getSigner, error],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet outside WalletProvider");
  return ctx;
}
