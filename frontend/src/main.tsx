import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { App } from "./App";
import { ToastProvider } from "./components/ui";
import { DataSourceProvider } from "./data/context";
import { ChainClockProvider } from "./web3/clock";
import { TxProvider } from "./web3/tx";
import { WalletProvider } from "./web3/wallet";
import { SettingsProvider, useSettings } from "./settings";
import "./index.css";

function Motion({ children }: { children: ReactNode }) {
  const { reduceMotion } = useSettings();
  return <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>{children}</MotionConfig>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SettingsProvider>
    <Motion>
      <ToastProvider>
        <WalletProvider>
          <ChainClockProvider>
            <DataSourceProvider>
              <TxProvider>
                <App />
              </TxProvider>
            </DataSourceProvider>
          </ChainClockProvider>
        </WalletProvider>
      </ToastProvider>
    </Motion>
    </SettingsProvider>
  </StrictMode>,
);
