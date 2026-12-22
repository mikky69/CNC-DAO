"use client"

import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { explorerUrl } from "@/lib/solana/config"

const STATUS_COLOR: Record<string, string> = {
  active: "#1db954",
  at_risk: "#f0a830",
  deceased: "#9ca3af",
  replaced: "#60a5fa",
  revoked: "#ef4444",
}
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`

export type CertificateSummary = {
  certificatePda: string
  certificateId: string
  treePda: string
  treeIdHex: string
  asset: string
  initialHolder: string
  currentHolder: string
  status: string
  approvers: string[]
  mintTx: string | null
  issuedAt: string
}

/** A Tree Certificate as indexed from chain, with its status history. Explorer links are the source of truth. */
export function CertificateCard({ c, viewerWallet }: { c: CertificateSummary; viewerWallet?: string | null }) {
  const detail = useQuery(api.certificates.get, { certificatePda: c.certificatePda })
  const transferred = c.currentHolder !== c.initialHolder
  const youHold = viewerWallet && viewerWallet === c.currentHolder
  return (
    <div className="rounded-3xl border border-border bg-card p-5" data-testid="certificate-card">
      <div className="flex items-center justify-between">
        <div className="font-mono text-sm font-bold text-foreground">{c.certificateId}</div>
        <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase" style={{ color: STATUS_COLOR[c.status] ?? "inherit" }}>
          {c.status.replace("_", " ")}
        </span>
      </div>
      <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
        <div className="flex justify-between gap-2">
          <span>Tree ID</span>
          <a className="font-mono text-foreground hover:underline" href={explorerUrl("address", c.treePda)} target="_blank" rel="noopener noreferrer" title={c.treeIdHex}>
            {c.treeIdHex.slice(0, 8)}…{c.treeIdHex.slice(-6)}
          </a>
        </div>
        <div className="flex justify-between gap-2">
          <span>Certificate NFT</span>
          <a className="font-mono font-bold text-[#1db954] hover:underline" href={explorerUrl("address", c.asset)} target="_blank" rel="noopener noreferrer">
            {short(c.asset)}
          </a>
        </div>
        <div className="flex justify-between gap-2">
          <span>Current owner</span>
          <span className="font-mono text-foreground">
            {short(c.currentHolder)}
            {youHold ? " (you)" : ""}
            {transferred ? " · transferred" : ""}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Nature Hero approvals</span>
          <span className="text-foreground">{c.approvers.length}</span>
        </div>
        {c.mintTx && (
          <div className="flex justify-between gap-2">
            <span>Mint transaction</span>
            <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("tx", c.mintTx)} target="_blank" rel="noopener noreferrer">
              {short(c.mintTx)}
            </a>
          </div>
        )}
        <div className="flex justify-between gap-2">
          <span>Issued</span>
          <span className="text-foreground">{new Date(c.issuedAt).toLocaleString()}</span>
        </div>
      </div>
      {detail?.history && detail.history.length > 0 && (
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Status history</div>
          <ol className="space-y-1 text-[11px] text-muted-foreground">
            {detail.history.map((h: any) => (
              <li key={h._id} className="flex justify-between gap-2">
                <span>
                  {String(h.from ?? "—").replace("_", " ")} → <span className="text-foreground">{String(h.to).replace("_", " ")}</span>
                  {typeof h.reasonCode === "number" ? ` (reason ${h.reasonCode})` : ""}
                </span>
                {h.txSignature && (
                  <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("tx", h.txSignature)} target="_blank" rel="noopener noreferrer">
                    {short(h.txSignature)}
                  </a>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}
