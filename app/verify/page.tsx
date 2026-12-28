"use client"

import { useEffect, useState } from "react"
import { Header } from "@/components/Header"
import { Footer } from "@/components/Footer"
import { explorerUrl } from "@/lib/solana/config"
import { ipfsUrl } from "@/lib/ipfs"
import type { api } from "@/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"

type Result = {
  certificate: NonNullable<FunctionReturnType<typeof api.certificates.get>>
  chain: { owner: string | null; burned: boolean; genuine: boolean; status: string | null }
}
const label = (s: string) => s.replace("_", " ")

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 border-b border-border py-2 text-xs last:border-0">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="break-all font-mono text-foreground">{children}</dd>
    </div>
  )
}

/** Public certificate lookup. No sign-in: a buyer can check a certificate before accepting it. */
export default function VerifyCertificatePage() {
  const [ref, setRef] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  async function check(value: string) {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch(`/api/certificates/verify?ref=${encodeURIComponent(value)}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error)
      setResult(body)
    } catch (e: any) {
      setError(e.message ?? "The certificate could not be checked")
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get("ref")
    if (!fromLink) return
    setRef(fromLink)
    void check(fromLink)
  }, [])

  const c = result?.certificate
  const chain = result?.chain
  return (
    <main className="bg-background font-[family-name:var(--font-space-grotesk)] text-foreground">
      <Header />
      <section className="mx-auto min-h-[60vh] max-w-2xl px-6 py-20">
        <h1 className="font-[family-name:var(--font-syne)] text-3xl font-bold">Verify a Tree Certificate</h1>
        <p className="mt-2 text-sm text-muted-foreground">Enter a certificate ID or NFT address. Owner and status are read from Solana each time you check.</p>
        <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void check(ref) }}>
          <input
            aria-label="Certificate ID or NFT address"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="NTR-CERT-000001"
            required
            className="min-w-0 flex-1 rounded-xl border border-border bg-background px-4 py-2 font-mono text-sm"
          />
          <button disabled={busy} className="rounded-full bg-[#1db954] px-5 py-2 text-sm font-bold text-black disabled:opacity-50">{busy ? "Checking…" : "Verify"}</button>
        </form>
        {error && <p role="alert" className="mt-4 text-sm text-red-500">{error}</p>}
        {c && chain && (
          <div className="mt-6 rounded-3xl border border-border bg-card p-5" data-testid="verify-result">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono font-bold">{c.certificateId}</span>
              <span className={`text-xs font-bold uppercase ${chain.status === "active" ? "text-[#1db954]" : "text-[#f0a830]"}`}>{chain.burned ? "burned by its holder" : label(chain.status ?? "unknown")}</span>
            </div>
            {!chain.genuine && <p role="alert" className="mb-3 text-xs text-red-500">This NFT is not in the Naturre certificate collection.</p>}
            {chain.status && chain.status !== c.status && (
              <p className="mb-3 text-xs text-[#f0a830]">Naturre has changed this certificate to “{label(c.status)}”. The on-chain update is still being written.</p>
            )}
            {c.tree.imageUrl && <img src={c.tree.imageUrl} alt={c.tree.name} className="mb-3 h-52 w-full rounded-2xl object-cover" />}
            <dl>
              <Row name="Current owner (on chain)">{chain.owner ?? "None"}</Row>
              <Row name="Tree ID">{c.treeIdHex}</Row>
              <Row name="Tree">{c.tree.name} · {c.tree.species}</Row>
              <Row name="Region">{c.tree.region} (about {c.tree.lat.toFixed(1)}, {c.tree.lng.toFixed(1)})</Row>
              <Row name="Planted">{c.tree.plantingDate ?? "Unknown"}</Row>
              <Row name="Verified">{c.tree.verifiedAt ? new Date(c.tree.verifiedAt).toLocaleDateString() : "Unknown"}</Row>
              <Row name="Verified by">{c.approvers.length} Nature Heroes: {c.approvers.map((a) => `${a.slice(0, 4)}…${a.slice(-4)}`).join(", ")}</Row>
              <Row name="Issued">{new Date(c.issuedAt).toLocaleDateString()}</Row>
              <Row name="NFT"><a className="text-[#1db954] hover:underline" href={explorerUrl("address", c.asset)} target="_blank" rel="noopener noreferrer">{c.asset}</a></Row>
              <Row name="Published record"><a className="text-[#1db954] hover:underline" href={ipfsUrl(c.metadataUri) ?? undefined} target="_blank" rel="noopener noreferrer">{c.metadataUri}</a></Row>
            </dl>
            {c.history.length > 0 && (
              <ol className="mt-4 space-y-1 text-[11px] text-muted-foreground">
                {c.history.map((h) => <li key={h.seq}>{new Date(h.timestamp).toLocaleDateString()}: {label(h.from)} → {label(h.to)} (reason {h.reasonCode})</li>)}
              </ol>
            )}
            <p className="mt-4 text-[11px] text-muted-foreground">
              A certificate records a verified planting. It does not by itself confer carbon credits, financial returns, DAO rights or ownership of the tree. Exact location and evidence photos are private.
            </p>
          </div>
        )}
      </section>
      <Footer />
    </main>
  )
}
