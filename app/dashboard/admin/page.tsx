"use client"

import { ipfsUrl } from "@/lib/ipfs"
import { useState } from "react"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { api } from "@/convex/_generated/api"
import { useSessionToken, useSessionUser } from "@/lib/useAuth"
import { naturreApi } from "@/lib/solana/client"
import { explorerUrl } from "@/lib/solana/config"
import { MintFees } from "@/components/MintFees"

/**
 * Admin console. Every action is authorised on the server by capability; the
 * server then writes the new status to the NFT itself.
 */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-border bg-card p-5">
      <h2 className="mb-3 text-base font-bold text-foreground">{title}</h2>
      {children}
    </section>
  )
}

type NftRecord = FunctionReturnType<typeof api.admin.findNftRecords>["clan" | "certificates"][number]

/** Who holds an NFT, whether its status has reached the chain, and everything that was done to it. */
function RecordDetails({ r }: { r: NftRecord }) {
  const { member } = r
  return (
    <details className="w-full text-[11px] text-muted-foreground">
      <summary className="cursor-pointer">
        {member.email ?? member.name ?? "Wallet account"} · {r.onChain ? "status on chain" : "on-chain update queued"} · {r.history.length} change{r.history.length === 1 ? "" : "s"}
      </summary>
      <div className="mt-1 space-y-1 break-all border-l border-border pl-3">
        <div>NFT <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("address", r.asset)} target="_blank" rel="noopener noreferrer">{r.asset}</a></div>
        <div>Held in <span className="font-mono">{r.wallet || "no wallet (burned)"}</span></div>
        <div>Member&apos;s linked wallet <span className="font-mono">{member.linkedWallet ?? "none"}</span></div>
        <div>Minted in <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("tx", r.mintTx)} target="_blank" rel="noopener noreferrer">{r.mintTx.slice(0, 16)}…</a></div>
        {r.history.map((h) => (
          <div key={h.seq}>
            {new Date(h.timestamp).toLocaleString()}: {h.from.replace("_", " ")} → {h.to.replace("_", " ")} by {h.actor}, reason {h.reasonCode}, case {h.caseRef}
            {h.txSignature && <> · <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("tx", h.txSignature)} target="_blank" rel="noopener noreferrer">{h.txSignature.slice(0, 8)}…</a></>}
          </div>
        ))}
      </div>
    </details>
  )
}

export default function AdminPage() {
  const user = useSessionUser()
  const sessionToken = useSessionToken()
  const isAdmin = user?.role === "admin" || user?.role === "super_admin"
  const jobs = useQuery(api.clan.listJobsForReview, isAdmin && sessionToken ? { sessionToken } : "skip") ?? []
  const [draftSearch, setDraftSearch] = useState("")
  const [search, setSearch] = useState("")
  const records = useQuery(api.admin.findNftRecords, isAdmin && sessionToken ? { sessionToken, search } : "skip")
  const memberships = records?.clan ?? []
  const certificates = records?.certificates ?? []
  const users = useQuery(api.users.listUsers, isAdmin && sessionToken ? { sessionToken } : "skip") ?? []
  const audit = useQuery(api.users.listAuditLog, isAdmin && sessionToken ? { sessionToken, limit: 50 } : "skip")
  const reviewJob = useMutation(api.clan.reviewJob)
  const categories = useQuery(api.clan.listCategories, {}) ?? []

  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  if (!user) return null
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Admin access required.</p>

  async function changeStatus(kind: "clan" | "certificate", asset: string, action: string) {
    setMessage(null)
    const reasonCode = window.prompt("Reason code (number):")
    if (reasonCode === null) return
    const caseRef = window.prompt("Case reference:")
    if (caseRef === null) return
    setBusy(asset)
    try {
      const r = await naturreApi<{ status: string; onChain: boolean }>("/api/admin/nft-status", sessionToken!, {
        kind, asset, action, reasonCode: Number(reasonCode), caseRef,
      })
      setMessage({ ok: true, text: `Status is now ${r.status.replace("_", " ")}.${r.onChain ? "" : " The on-chain update is queued and will be retried."}` })
    } catch (e: any) {
      setMessage({ ok: false, text: e.message })
    } finally {
      setBusy(null)
    }
  }

  async function review(jobId: (typeof jobs)[number]["_id"], approve: boolean) {
    setMessage(null)
    try {
      await reviewJob({ sessionToken: sessionToken!, jobId, approve, reason: approve ? undefined : ask("Reason for rejection:") })
      setMessage({ ok: true, text: approve ? "Artwork approved — the member can now mint." : "Artwork rejected." })
    } catch (e: any) {
      setMessage({ ok: false, text: e?.data ?? e?.message ?? "Review failed" })
    }
  }

  const ask = (q: string) => window.prompt(q) ?? ""

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-syne)] text-2xl font-bold text-foreground">Clan & Certificate Admin</h1>
          <p className="text-sm text-muted-foreground">Review artwork, moderate memberships and manage certificate status.</p>
        </div>
      </div>
      {message && (
        <div role="status" className={`rounded-xl px-4 py-2 text-xs ${message.ok ? "bg-[#1db954]/10 text-[#1db954]" : "bg-red-500/10 text-red-500"}`}>
          {message.text}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Clan supply">
          {categories.length === 0 && <p className="text-xs text-muted-foreground">No clans set up yet.</p>}
          {categories.map((c) => (
            <div key={c.categoryId} className="mb-2 flex items-center justify-between text-xs" data-testid={`supply-${c.name.toLowerCase()}`}>
              <span className="text-foreground">
                {c.name} <span className="text-muted-foreground">· {c.guardianTitle}</span>
              </span>
              <span className="font-mono text-muted-foreground">
                {c.minted.toLocaleString()} / {c.maxSupply.toLocaleString()} {c.enabled ? "" : "(closed)"}
              </span>
            </div>
          ))}
        </Section>

        <Section title="Nature Heroes">
          <p className="mb-2 text-xs text-muted-foreground">Heroes sign their votes with their linked wallet, so they need one before they can review trees.</p>
          <div className="space-y-1.5">
            {users
              .filter((u) => u.role === "nature_hero")
              .map((u) => (
                <div key={u._id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-foreground">{u.displayName ?? u.name ?? u.email}</span>
                  <span className="font-mono text-muted-foreground">{u.walletAddress ?? "no linked wallet"}</span>
                </div>
              ))}
          </div>
        </Section>
      </div>

      <Section title={`Clan artwork review (${jobs.length})`}>
        {jobs.length === 0 && <p className="text-xs text-muted-foreground">Nothing awaiting review.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          {jobs.map((j) => (
            <div key={j._id} className="rounded-2xl border border-border p-3 text-xs" data-testid={`art-review-${j.character.toLowerCase()}`}>
              {j.imageCid && <img src={ipfsUrl(j.imageCid) ?? undefined} alt="Artwork for review" className="mb-2 aspect-square w-full rounded-xl object-cover" />}
              <div className="font-semibold text-foreground">{j.character}</div>
              <div className="text-muted-foreground">{j.traits ? Object.entries(JSON.parse(j.traits) as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join(" · ") : ""}</div>
              <div className="mt-1 break-all text-[10px] text-muted-foreground">sha256 {j.imageSha256}</div>
              <div className="mt-2 flex gap-2">
                <button className="rounded-full bg-[#1db954] px-3 py-1 font-bold text-black" onClick={() => review(j._id, true)}>Approve</button>
                <button className="rounded-full border border-border px-3 py-1" onClick={() => review(j._id, false)}>Reject</button>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(draftSearch.trim()) }}>
        <input
          aria-label="Find an NFT"
          value={draftSearch}
          onChange={(e) => setDraftSearch(e.target.value)}
          placeholder="NFT address, certificate ID, wallet or member email"
          className="min-w-0 flex-1 rounded-xl border border-border bg-background px-4 py-2 text-xs"
        />
        <button className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black">Find NFT</button>
        {search && <button type="button" onClick={() => { setSearch(""); setDraftSearch("") }} className="rounded-full border border-border px-4 py-2 text-xs">Show newest</button>}
      </form>
      <p className="!mt-2 text-[11px] text-muted-foreground">{search ? `Results for “${search}”` : "Showing the 50 newest of each kind. Search to reach any other."}</p>

      <Section title="Clan memberships">
        <div className="space-y-1.5">
          {memberships.map((m) => (
            <div key={m.asset} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`membership-row-${m.categoryId}-${m.serial}`}>
              <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("address", m.asset)} target="_blank" rel="noopener noreferrer">
                {m.categoryId}#{m.serial} {m.asset.slice(0, 6)}…
              </a>
              <span className={m.status === "revoked" ? "text-red-500" : "text-muted-foreground"}>{m.status}</span>
              {m.status === "revoked" ? (
                <button className="rounded-full border border-border px-3 py-1" disabled={busy !== null} onClick={() => changeStatus("clan", m.asset, "restore")}>
                  Restore
                </button>
              ) : (
                <button className="rounded-full border border-red-500/40 px-3 py-1 text-red-500" disabled={busy !== null} onClick={() => changeStatus("clan", m.asset, "revoke")}>
                  Revoke recognition
                </button>
              )}
              <RecordDetails r={m} />
            </div>
          ))}
        </div>
      </Section>

      {user.role === "super_admin" && (
        <Section title="Mint fees">
          <MintFees sessionToken={sessionToken!} search={search} />
        </Section>
      )}

      <Section title="Certificate lifecycle">
        <div className="space-y-1.5">
          {certificates.map((c) => (
            <div key={c.asset} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`certificate-row-${c.certificateId}`}>
              <span className="font-mono text-foreground">{c.certificateId}</span>
              <span className="text-muted-foreground">{c.status}</span>
              <select
                defaultValue=""
                disabled={busy !== null}
                className="rounded-lg border border-border bg-background px-2 py-1"
                onChange={(e) => {
                  const action = e.target.value
                  e.target.value = ""
                  if (action) changeStatus("certificate", c.asset, action)
                }}
              >
                <option value="">Change status…</option>
                <option value="at_risk">Mark At Risk</option>
                <option value="active">Mark Active</option>
                <option value="deceased">Mark Deceased</option>
                <option value="replaced">Mark Replaced</option>
                <option value="revoke">Revoke</option>
                <option value="restore">Restore</option>
              </select>
              <RecordDetails r={c} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Audit log">
        <div className="max-h-72 space-y-1 overflow-y-auto text-[11px] text-muted-foreground">
          {(audit ?? []).map((a) => (
            <div key={a._id}>
              {new Date(a.createdAt).toLocaleString()} · <span className="text-foreground">{a.action}</span> · {a.actor} {a.targetId ? `→ ${a.targetId}` : ""}
            </div>
          ))}
        </div>
      </Section>
    </div>
  )
}
