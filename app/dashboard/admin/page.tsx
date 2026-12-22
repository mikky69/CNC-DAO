"use client"

import { ipfsUrl } from "@/lib/ipfs"
import { useState } from "react"
import { useMutation, useQuery } from "convex/react"
import { PublicKey } from "@solana/web3.js"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui"
import { api } from "@/convex/_generated/api"
import { useSessionToken, useSessionUser } from "@/lib/useAuth"
import {
  approveValidatorIx,
  certificateLifecycleIx,
  restoreMembershipIx,
  revokeMembershipIx,
  sendWalletIxs,
  useNaturrePrograms,
  type LifecycleAction,
} from "@/lib/solana/client"
import { explorerUrl } from "@/lib/solana/config"

/**
 * Admin console. Convex-side actions (art review, audit) require server-side
 * capabilities. On-chain actions are signed by the connected authority
 * wallet; the programmes reject any wallet that is not the configured
 * authority, so this UI cannot bypass on-chain permissions.
 */

const UNRESOLVED_POLICIES = [
  ["Clan Identity fee ($1 in SOL)", "Interface implemented (Pyth SOL/USD); fee mode Disabled until approved."],
  ["Certificate fee", "Programme rejects any non-zero fee mode (FeePolicyNotApproved)."],
  ["Treasury destination", "Not set; required before any fee can be enabled."],
  ["Refund policy", "Not defined; no refund path exists."],
  ["Certificate recipient policy", "Certificates are issued only to the registering account's linked wallet."],
  ["Carbon / DAO benefits", "Not conferred. Certificate metadata carries an explicit legal notice."],
  ["Lifecycle evidence policy", "Reason codes + case reference hash recorded on-chain; evidence standards pending."],
  ["Terra / Sylvia artwork mapping", "Approved by the owner 2026-12-21 (Terra = male, Sylvia = female)."],
  ["Precise location disclosure", "Public views coarsened to 0.1°; precise GPS only to owner and reviewers."],
] as const

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-border bg-card p-5">
      <h2 className="mb-3 text-base font-bold text-foreground">{title}</h2>
      {children}
    </section>
  )
}

export default function AdminPage() {
  const user = useSessionUser()
  const sessionToken = useSessionToken()
  const isAdmin = user?.role === "admin" || user?.role === "super_admin"
  const health = useQuery(api.sync.indexerHealth, {})
  const configs = useQuery(api.sync.programConfigs, {}) ?? []
  const jobs = useQuery(api.clan.listJobsForReview, isAdmin && sessionToken ? { sessionToken } : "skip") ?? []
  const memberships = useQuery(api.clan.gallery, { limit: 100 }) ?? []
  const certificates = useQuery(api.certificates.list, { limit: 100 }) ?? []
  const users = useQuery(api.users.listUsers, isAdmin && sessionToken ? { sessionToken } : "skip") ?? []
  const audit = useQuery(api.users.listAuditLog, isAdmin && sessionToken ? { sessionToken, limit: 50 } : "skip")
  const reviewJob = useMutation(api.clan.reviewJob)
  const categories = useQuery(api.clan.listCategories, {}) ?? []

  const programs = useNaturrePrograms()
  const { connection } = useConnection()
  const wallet = useWallet()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  if (!user) return null
  if (!isAdmin) return <p className="text-sm text-muted-foreground">Admin access required.</p>

  async function onChain(key: string, build: () => Promise<any>) {
    setMessage(null)
    if (!programs || !wallet.publicKey || !wallet.signTransaction) {
      setMessage({ ok: false, text: "Connect the authority wallet first." })
      return
    }
    setBusy(key)
    try {
      const ix = await build()
      const sig = await sendWalletIxs(connection, { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction }, [ix])
      setMessage({ ok: true, text: `Submitted ${sig.slice(0, 12)}… — the indexer will reflect it shortly.` })
    } catch (e: any) {
      const t = String(e?.message ?? e)
      // Surface the programme's own error (e.g. InvalidStatusTransition) instead of the raw simulation dump.
      const anchor = t.match(/Error Code: (\w+)\. Error Number: \d+\. Error Message: ([^"\n]+?)\.?["\n]/)
      setMessage({
        ok: false,
        text: t.includes("Unauthorized") || t.includes("2003") || t.includes("ConstraintRaw")
          ? "This wallet is not the configured on-chain authority."
          : anchor ? `Rejected by the programme: ${anchor[2].replace(/\.+$/, "")} (${anchor[1]}).` : t,
      })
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
  const askReason = () => Number(ask("Reason code (number):") || "0")

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-syne)] text-2xl font-bold text-foreground">Clan & Certificate Admin</h1>
          <p className="text-sm text-muted-foreground">On-chain actions are signed by your connected authority wallet.</p>
        </div>
        <WalletMultiButton />
      </div>
      {message && (
        <div role="status" className={`rounded-xl px-4 py-2 text-xs ${message.ok ? "bg-[#1db954]/10 text-[#1db954]" : "bg-red-500/10 text-red-500"}`}>
          {message.text}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Programmes (indexed)">
          {configs.length === 0 && <p className="text-xs text-muted-foreground">No configuration indexed yet.</p>}
          {configs.map((c) => (
            <div key={c.program} className="mb-2 text-xs text-muted-foreground">
              <span className="font-mono text-foreground">{c.program}</span> · {c.isPaused ? <span className="text-red-500">paused</span> : "live"} · slot {c.lastSyncedSlot}
            </div>
          ))}
          <div className="mt-3 text-xs text-muted-foreground">
            Indexer: {health?.checkpoints.map((k) => `${k.key} @ ${k.lastSlot}`).join(", ") || "no checkpoint"} · unresolved errors: {String(health?.unresolvedErrors ?? 0)}
          </div>
        </Section>

        <Section title="Clan supply (on-chain, indexed)">
          {categories.length === 0 && <p className="text-xs text-muted-foreground">No clans indexed yet.</p>}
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
          <div className="mt-2 text-[11px] text-muted-foreground">
            Certificates indexed: {certificates.length} · Clan badges indexed: {memberships.length}
          </div>
        </Section>

        <Section title="Pending decisions (implemented as disabled interfaces)">
          <ul className="space-y-1.5 text-xs">
            {UNRESOLVED_POLICIES.map(([k, v]) => (
              <li key={k}>
                <span className="font-semibold text-foreground">{k}:</span> <span className="text-muted-foreground">{v}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title={`Clan artwork review (${jobs.length})`}>
        {jobs.length === 0 && <p className="text-xs text-muted-foreground">Nothing awaiting review.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          {jobs.map((j) => (
            <div key={j._id} className="rounded-2xl border border-border p-3 text-xs" data-testid={`art-review-${j.character.toLowerCase()}`}>
              {j.imageCid && <img src={ipfsUrl(j.imageCid) ?? undefined} alt="Artwork for review" className="mb-2 aspect-square w-full rounded-xl object-cover" />}
              <div className="font-semibold text-foreground">{j.character}</div>
              <div className="text-muted-foreground">{j.provider} · {j.model}</div>
              <div className="mt-1 break-all text-[10px] text-muted-foreground">sha256 {j.imageSha256}</div>
              <div className="mt-2 flex gap-2">
                <button className="rounded-full bg-[#1db954] px-3 py-1 font-bold text-black" onClick={() => review(j._id, true)}>Approve</button>
                <button className="rounded-full border border-border px-3 py-1" onClick={() => review(j._id, false)}>Reject</button>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Nature Hero validators (on-chain)">
        <p className="mb-2 text-xs text-muted-foreground">Approve as on-chain validator: requires the verifier-manager wallet. The hero must have a linked wallet.</p>
        <div className="space-y-1.5">
          {users
            .filter((u) => u.role === "nature_hero")
            .map((u) => (
              <div key={u._id} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`validator-row-${u.walletAddress ?? u._id}`}>
                <span className="text-foreground">{u.displayName ?? u.name ?? u.email}</span>
                <span className="font-mono text-muted-foreground">{u.walletAddress ?? "no wallet"}</span>
                {u.isValidatorActive ? (
                  <span className="text-[#1db954]">active validator</span>
                ) : (
                  <button
                    disabled={!u.walletAddress || !u.accountHash || busy !== null}
                    className="rounded-full border border-border px-3 py-1 disabled:opacity-40"
                    onClick={() => onChain(`v-${u._id}`, () => approveValidatorIx(programs!.naturre, wallet.publicKey!, new PublicKey(u.walletAddress!), u.accountHash!))}
                  >
                    {!u.walletAddress ? "Needs linked wallet" : !u.accountHash ? "Awaiting identity sync" : "Approve on-chain"}
                  </button>
                )}
              </div>
            ))}
        </div>
      </Section>

      <Section title="Clan memberships">
        <div className="space-y-1.5">
          {memberships.map((m) => (
            <div key={m.membershipPda} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`membership-row-${m.categoryId}-${m.serial}`}>
              <a className="font-mono text-[#1db954] hover:underline" href={explorerUrl("address", m.mint)} target="_blank" rel="noopener noreferrer">
                {m.categoryId}#{m.serial} {m.mint.slice(0, 6)}…
              </a>
              <span className={m.status === "revoked" ? "text-red-500" : "text-muted-foreground"}>{m.status}</span>
              {m.status === "revoked" ? (
                <button className="rounded-full border border-border px-3 py-1" disabled={busy !== null} onClick={() => onChain(m.membershipPda, () => restoreMembershipIx(programs!.clan, wallet.publicKey!, new PublicKey(m.membershipPda), askReason(), ask("Case reference:")))}>
                  Restore
                </button>
              ) : (
                <button className="rounded-full border border-red-500/40 px-3 py-1 text-red-500" disabled={busy !== null} onClick={() => onChain(m.membershipPda, () => revokeMembershipIx(programs!.clan, wallet.publicKey!, new PublicKey(m.membershipPda), askReason(), ask("Case reference:")))}>
                  Revoke recognition
                </button>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Certificate lifecycle">
        <div className="space-y-1.5">
          {certificates.map((c) => (
            <div key={c.certificatePda} className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid={`certificate-row-${c.certificateId}`}>
              <span className="font-mono text-foreground">{c.certificateId}</span>
              <span className="text-muted-foreground">{c.status}</span>
              <select
                defaultValue=""
                disabled={busy !== null}
                className="rounded-lg border border-border bg-background px-2 py-1"
                onChange={(e) => {
                  const action = e.target.value as LifecycleAction
                  e.target.value = ""
                  if (!action) return
                  const replacement = action === "replaced" ? ask("Replacement tree PDA:") : ""
                  onChain(c.certificatePda, () =>
                    certificateLifecycleIx(programs!.naturre, wallet.publicKey!, new PublicKey(c.certificatePda), action, askReason(), ask("Case reference:"), replacement ? new PublicKey(replacement) : null),
                  )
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
