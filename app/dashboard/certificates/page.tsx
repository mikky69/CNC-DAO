"use client"

import { useState } from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useSessionToken, useSessionUser } from "@/lib/useAuth"
import { useServerTx } from "@/lib/useServerTx"
import { explorerUrl } from "@/lib/solana/config"
import { WalletLinkCard } from "@/components/WalletLinkCard"

const STATUS_COLOR: Record<string, string> = {
  active: "#1db954",
  at_risk: "#f0a830",
  deceased: "#9ca3af",
  replaced: "#60a5fa",
  revoked: "#ef4444",
}

function EvidenceUploader({ treeId, sessionToken }: { treeId: Id<"trees">; sessionToken: string }) {
  const generateUploadUrl = useMutation(api.trees.generateEvidenceUploadUrl)
  const attachEvidence = useMutation(api.trees.attachEvidence)
  const evidence = useQuery(api.trees.listEvidence, { sessionToken, treeId }) ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const url = await generateUploadUrl({ sessionToken })
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file })
      if (!res.ok) throw new Error("Upload failed")
      const { storageId } = await res.json()
      await attachEvidence({ sessionToken, treeId, storageId })
    } catch (err: any) {
      setError(err?.data ?? err?.message ?? "Upload failed")
    } finally {
      setBusy(false)
      e.target.value = ""
    }
  }

  return (
    <div className="mt-2">
      <div className="text-[11px] text-muted-foreground">
        Private evidence photos: {evidence.length} (never published; only their hash goes on-chain)
      </div>
      <label className="mt-1 inline-block cursor-pointer rounded-full border border-border px-3 py-1 text-[11px] text-foreground hover:bg-muted">
        {busy ? "Uploading…" : "Add evidence photo"}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="hidden" onChange={onFile} disabled={busy} />
      </label>
      {error && <div className="mt-1 text-[11px] text-red-500">{error}</div>}
    </div>
  )
}

export default function CertificatesPage() {
  const user = useSessionUser()
  const sessionToken = useSessionToken()
  const trees = useQuery(api.trees.listMine, sessionToken ? { sessionToken } : "skip") ?? []
  const certificates = useQuery(api.certificates.mine, sessionToken ? { sessionToken } : "skip") ?? []
  const tx = useServerTx()

  if (!user || !sessionToken) return null

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="font-[family-name:var(--font-syne)] text-2xl font-bold text-foreground">Tree Certificates</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Register a tree on-chain with private evidence, get two independent Nature Hero approvals, then mint your Naturre
          Tree Certificate. A certificate records a verified planting; it does not by itself confer carbon credits,
          financial returns or DAO rights.
        </p>
      </div>

      <WalletLinkCard />

      {certificates.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-foreground">Your certificates</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {certificates.map((c) => (
              <div key={c.certificatePda} className="rounded-3xl border border-border bg-card p-5">
                <div className="flex items-center justify-between">
                  <div className="font-mono text-sm font-bold text-foreground">{c.certificateId}</div>
                  <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase" style={{ color: STATUS_COLOR[c.status] ?? "inherit" }}>
                    {c.status.replace("_", " ")}
                  </span>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">Issued {new Date(c.issuedAt).toLocaleDateString()}</div>
                <a className="mt-2 block text-xs text-[#1db954] hover:underline" href={explorerUrl("address", c.asset)} target="_blank" rel="noopener noreferrer">
                  Verify asset on Solana Explorer →
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-foreground">Your trees</h2>
          <Link href="/tree-reg" className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black">
            Register a tree
          </Link>
        </div>
        {trees.length === 0 && <p className="text-sm text-muted-foreground">No trees yet.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {trees.map((t) => {
            const step =
              t.certificateId ? "certified" :
              t.onChainStatus === "verified" ? "verified" :
              t.onChainStatus === "rejected" ? "rejected" :
              t.onChainPda ? "in_review" :
              t.registrationStatus === "tx_pending" ? "tx_pending" :
              t.treeUuid ? "draft" : "legacy"
            return (
              <div key={t._id} className="rounded-3xl border border-border bg-card p-5">
                <div className="text-sm font-bold text-foreground">{t.name}</div>
                <div className="text-xs text-muted-foreground">{t.species} · {t.location}</div>
                <div className="mt-2 text-xs">
                  {step === "legacy" && <span className="text-muted-foreground">Registered before on-chain certificates; re-register to certify.</span>}
                  {step === "draft" && <span className="text-muted-foreground">Draft — add evidence, then register on-chain.</span>}
                  {step === "tx_pending" && <span className="text-[#f0a830]">Registration transaction pending.</span>}
                  {step === "in_review" && <span className="text-[#f0a830]">On-chain · Nature Hero approvals: {t.approvalsCount ?? 0}/2</span>}
                  {step === "rejected" && <span className="text-red-500">Rejected by Nature Heroes.</span>}
                  {step === "verified" && <span className="text-[#1db954]">Verified on-chain — ready for certificate.</span>}
                  {step === "certified" && <span className="text-[#a78bfa]">{t.certificateId} · {t.certificateStatus?.replace("_", " ")}</span>}
                </div>
                {(step === "draft" || step === "tx_pending") && t.registrationStatus !== "registered" && (
                  <>
                    <EvidenceUploader treeId={t._id} sessionToken={sessionToken} />
                    <button
                      onClick={() => tx.run("/api/trees/register-tx", { treeId: t._id })}
                      disabled={tx.busy}
                      className="mt-3 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black disabled:opacity-50"
                    >
                      {tx.busy ? "Confirm in your wallet…" : "Register on-chain"}
                    </button>
                  </>
                )}
                {step === "verified" && (
                  <button
                    onClick={() => tx.run("/api/certificates/mint-tx", { treeId: t._id })}
                    disabled={tx.busy}
                    className="mt-3 rounded-full bg-[#a78bfa] px-4 py-2 text-xs font-bold text-black disabled:opacity-50"
                  >
                    {tx.busy ? "Confirm in your wallet…" : "Mint Tree Certificate"}
                  </button>
                )}
                {t.onChainPda && (
                  <a className="mt-2 block text-[11px] text-[#1db954] hover:underline" href={explorerUrl("address", t.onChainPda)} target="_blank" rel="noopener noreferrer">
                    On-chain tree record →
                  </a>
                )}
              </div>
            )
          })}
        </div>
        {tx.error && <p role="alert" className="mt-3 text-xs text-red-500">{tx.error}</p>}
        {tx.signature && (
          <p className="mt-3 text-xs text-muted-foreground">
            Submitted{" "}
            <a className="text-[#1db954] hover:underline" href={explorerUrl("tx", tx.signature)} target="_blank" rel="noopener noreferrer">
              {tx.signature.slice(0, 10)}…
            </a>
            . Status updates once the indexer confirms it on-chain.
          </p>
        )}
      </section>
    </div>
  )
}
