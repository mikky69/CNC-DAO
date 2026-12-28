"use client"

import { explorerUrl, getCluster } from "@/lib/solana/config"
import type { useMint } from "@/lib/useMint"

const sol = (lamports: number) => `${(lamports / 1e9).toLocaleString("en-US", { maximumFractionDigits: 6 })} SOL`

/** Mint button → cost review → wallet approval, for one item. */
export function MintPanel({ id, label, path, body, mint }: { id: string; label: string; path: string; body: unknown; mint: ReturnType<typeof useMint> }) {
  const mine = mint.target === id
  const running = mint.stage !== "idle" && mint.stage !== "confirmed"
  const q = mine ? mint.quote : null
  return (
    <div className="mt-3 text-xs">
      {mine && mint.stage === "quoted" && q ? (
        <div className="rounded-2xl border border-border p-3" data-testid="mint-quote">
          <div className="flex justify-between text-muted-foreground">
            <span>Naturre mint fee (${q.feeUsd})</span>
            <span className="text-foreground">{sol(q.feeLamports)}</span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>Network cost</span>
            <span className="text-foreground">{sol(q.networkLamports)}</span>
          </div>
          <div className="mt-1 flex justify-between font-bold text-foreground">
            <span>You pay</span>
            <span>{sol(q.totalLamports)}</span>
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            1 SOL = ${q.solUsd.toFixed(2)} at {new Date(q.quotedAt).toLocaleTimeString()}. This quote expires in about a minute.
          </div>
          {getCluster() !== "mainnet-beta" && <div className="mt-1 text-[10px] text-muted-foreground">{getCluster()}: test SOL, no real value.</div>}
          <div className="mt-2 flex gap-2">
            <button onClick={mint.approve} className="flex-1 rounded-full bg-[#a78bfa] px-3 py-2 font-bold text-black">Approve in wallet</button>
            <button onClick={mint.cancel} className="rounded-full border border-border px-3 py-2 text-muted-foreground">Cancel</button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => mint.prepare(id, path, body)}
          disabled={running || (mine && mint.stage === "confirmed")}
          className="w-full rounded-full bg-[#a78bfa] px-4 py-2 font-bold text-black disabled:opacity-50"
        >
          {!mine ? label : mint.stage === "preparing" ? "Preparing…" : mint.stage === "signing" ? "Confirm in your wallet…" : mint.stage === "confirming" ? "Waiting for the network…" : mint.stage === "confirmed" ? "Minted" : label}
        </button>
      )}
      {mine && mint.error && <p role="alert" className="mt-2 text-red-500">{mint.error}</p>}
      {mine && mint.signature && (
        <a className="mt-2 block text-[11px] text-[#1db954] hover:underline" href={explorerUrl("tx", mint.signature)} target="_blank" rel="noopener noreferrer">
          View transaction →
        </a>
      )}
    </div>
  )
}
