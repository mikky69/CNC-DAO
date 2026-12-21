"use client"

import { type ReactNode, useMemo } from "react"
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react"
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui"
// Individual adapter packages: the @solana/wallet-adapter-wallets barrel pulls in
// Torus/Ethereum dependencies that break the build.
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom"
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare"
import { CoinbaseWalletAdapter } from "@solana/wallet-adapter-coinbase"
import { getRpcUrl } from "@/lib/solana/config"

// Import the default wallet adapter CSS
import "@solana/wallet-adapter-react-ui/styles.css"

// Cluster comes from NEXT_PUBLIC_SOLANA_CLUSTER (default: localnet). Never defaults to mainnet.
const SOLANA_RPC = getRpcUrl()

export function SolanaWalletProvider({ children }: { children: ReactNode }) {
  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
      new CoinbaseWalletAdapter(),
      // Backpack uses the standard wallet adapter detection — it shows up
      // automatically if the user has the Backpack browser extension installed,
      // via the wallet-standard protocol. No explicit adapter class needed.
    ],
    []
  )

  return (
    <ConnectionProvider endpoint={SOLANA_RPC}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  )
}
