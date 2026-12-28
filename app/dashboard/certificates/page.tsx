"use client"

import { useState } from "react"
import Link from "next/link"
import { useMutation, useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useSessionToken, useSessionUser } from "@/lib/useAuth"
import { useMint } from "@/lib/useMint"
import { naturreApi } from "@/lib/solana/client"
import { MintPanel } from "@/components/MintPanel"
import { WalletLinkCard } from "@/components/WalletLinkCard"
import { CertificateCard } from "@/components/CertificateCard"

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
        Private evidence photos: {evidence.length} (never published; only their hash is public)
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
  const mint = useMint()
  const [submitting, setSubmitting] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<{ id: string; text: string } | null>(null)
  const [replaces, setReplaces] = useState<Record<string, string>>({})
  // A certified tree marked deceased can be succeeded by a new planting.
  const replaceable = trees.filter((t) => t.certificateId && !t.replacedByTreeId)

  async function submit(treeId: string) {
    setSubmitError(null)
    setSubmitting(treeId)
    try {
      await naturreApi("/api/trees/submit", sessionToken!, { treeId, replacesTreeId: replaces[treeId] || undefined })
    } catch (e: any) {
      setSubmitError({ id: treeId, text: e.message })
    } finally {
      setSubmitting(null)
    }
  }

  if (!user || !sessionToken) return null

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="font-[family-name:var(--font-syne)] text-2xl font-bold text-foreground">Tree Certificates</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Register a tree with private evidence, get two independent Nature Hero approvals, then mint your Naturre Tree
          Certificate. You need a Clan Identity to mint one. A certificate records a verified planting; it does not by itself confer carbon credits,
          financial returns or DAO rights.
        </p>
      </div>

      <WalletLinkCard />

      {certificates.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-foreground">Your certificates</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {certificates.map((c) => (
              <CertificateCard key={c.asset} c={c} viewerWallet={user.walletAddress} />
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
              t.status === "verified" ? "verified" :
              t.status === "rejected" ? "rejected" :
              t.registrationStatus === "submitted" ? "in_review" :
              t.treeUuid ? "draft" : "legacy"
            return (
              <div key={t._id} className="rounded-3xl border border-border bg-card p-5">
                <div className="text-sm font-bold text-foreground">{t.name}</div>
                <div className="text-xs text-muted-foreground">{t.species} · {t.location}</div>
                <div className="mt-2 text-xs">
                  {step === "legacy" && <span className="text-muted-foreground">Registered before certificates existed; register it again to certify it.</span>}
                  {step === "draft" && <span className="text-muted-foreground">Draft — add evidence, then submit for review.</span>}
                  {step === "in_review" && <span className="text-[#f0a830]">In review · Nature Hero approvals: {t.approvalsCount ?? 0}/2</span>}
                  {step === "rejected" && <span className="text-red-500">Rejected by Nature Heroes.</span>}
                  {step === "verified" && <span className="text-[#1db954]">Verified — ready for certificate.</span>}
                  {step === "certified" && <span className="text-[#a78bfa]">{t.certificateId} · {t.certificateStatus?.replace("_", " ")}</span>}
                </div>
                {step === "draft" && (
                  <>
                    <EvidenceUploader treeId={t._id} sessionToken={sessionToken} />
                    {replaceable.length > 0 && (
                      <select
                        aria-label="Replaces a certified tree"
                        value={replaces[t._id] ?? ""}
                        onChange={(e) => setReplaces({ ...replaces, [t._id]: e.target.value })}
                        className="mt-3 block w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                      >
                        <option value="">New tree (does not replace another)</option>
                        {replaceable.map((r) => <option key={r._id} value={r._id}>Replaces {r.certificateId} · {r.name}</option>)}
                      </select>
                    )}
                    <button
                      onClick={() => submit(t._id)}
                      disabled={submitting !== null}
                      className="mt-3 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black disabled:opacity-50"
                    >
                      {submitting === t._id ? "Submitting…" : "Submit for verification"}
                    </button>
                    {submitError?.id === t._id && <p role="alert" className="mt-2 text-xs text-red-500">{submitError.text}</p>}
                  </>
                )}
                {step === "verified" && (
                  <MintPanel id={t._id} label="Mint Tree Certificate" path="/api/certificates/mint-tx" body={{ treeId: t._id }} mint={mint} />
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
