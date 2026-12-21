"use client"

import { useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { naturreApi, signAndSendServerTx } from "@/lib/solana/client"
import { useSessionToken } from "@/lib/useAuth"

type Built = { mintRecordId: string; transaction: string; lastValidBlockHeight: number }

/**
 * Runs: server builds + attestor co-signs → wallet signs & submits →
 * server verifies the landed transaction. Returns the signature.
 */
export function useServerTx() {
  const sessionToken = useSessionToken()
  const { connection } = useConnection()
  const wallet = useWallet()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)

  async function run<T extends Built>(path: string, body: unknown): Promise<(T & { signature: string }) | null> {
    setError(null)
    setSignature(null)
    if (!sessionToken) return setError("Sign in first"), null
    if (!wallet.publicKey || !wallet.signTransaction) return setError("Connect your linked wallet first"), null
    setBusy(true)
    try {
      const built = await naturreApi<T>(path, sessionToken, body)
      const sig = await signAndSendServerTx(
        connection,
        { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction },
        built.transaction,
        built.lastValidBlockHeight,
      )
      setSignature(sig)
      await naturreApi("/api/tx/confirm", sessionToken, { mintRecordId: built.mintRecordId, signature: sig }).catch(() => {})
      return { ...built, signature: sig }
    } catch (e: any) {
      setError(e?.message ?? "Transaction failed")
      return null
    } finally {
      setBusy(false)
    }
  }

  return { run, busy, error, signature, setError }
}
