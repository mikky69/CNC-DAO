"use client"

import { useState } from "react"
import { useQuery } from "convex/react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { api } from "@/convex/_generated/api"
import { naturreApi, signAndSendRefund, type PreparedRefund } from "@/lib/solana/client"
import { explorerUrl } from "@/lib/solana/config"

/** Paid mint fees and refunds. A refund needs a super admin here and the treasury wallet's signature. */
export function MintFees({ sessionToken, search }: { sessionToken: string; search: string }) {
  const fees = useQuery(api.refunds.listFees, { sessionToken, search }) ?? []
  const { connection } = useConnection()
  const wallet = useWallet()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function refund(fee: (typeof fees)[number]) {
    setMessage(null)
    if (wallet.publicKey?.toBase58() !== fee.treasury || !wallet.signTransaction) {
      return setMessage(`Connect the treasury wallet ${fee.treasury} to refund this fee.`)
    }
    const reasonCode = window.prompt("Reason code (number):")
    if (reasonCode === null) return
    const caseRef = window.prompt("Case reference:")
    if (caseRef === null) return
    setBusy(fee.asset)
    try {
      const prepared = await naturreApi<PreparedRefund>("/api/admin/refund", sessionToken, { asset: fee.asset, reasonCode: Number(reasonCode), caseRef })
      const { resend } = await signAndSendRefund(connection, { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction }, prepared)
      setMessage("Refund sent. Waiting for the network…")
      for (let i = 0; i < 20; i++) {
        const { status } = await naturreApi<{ status: string }>("/api/admin/refund", sessionToken, { asset: fee.asset, confirm: true })
        if (status === "paid") return setMessage("Refund complete.")
        if (status === "lapsed") return setMessage("The network did not process this refund in time. Nothing was sent, so you can try again.")
        await resend()
        await new Promise((r) => setTimeout(r, 4000))
      }
      setMessage("The refund is taking longer than usual. It will be marked as refunded once it is final.")
    } catch (e: any) {
      setMessage(e.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <p className="mb-2 text-xs text-muted-foreground">
        A failed mint never takes the fee. A refund returns the fee to the wallet that paid it; the member keeps the NFT and cannot mint it again.
      </p>
      {message && <p role="status" className="mb-2 break-all text-xs text-[#f0a830]">{message}</p>}
      <div className="space-y-1.5">
        {fees.map((f) => (
          <div key={f.asset} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`fee-row-${f.asset}`}>
            <span className="text-foreground">{f.kind === "clan" ? "Clan Identity" : "Tree Certificate"}</span>
            <span className="font-mono text-muted-foreground">{f.wallet.slice(0, 6)}… · {(f.feeLamports / 1e9).toFixed(6)} SOL</span>
            {f.refundTx ? (
              <a className="text-[#1db954] hover:underline" href={explorerUrl("tx", f.refundTx)} target="_blank" rel="noopener noreferrer">Refunded</a>
            ) : (
              <button className="rounded-full border border-border px-3 py-1" disabled={busy !== null} onClick={() => refund(f)}>
                {busy === f.asset ? "Refunding…" : "Refund fee"}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
