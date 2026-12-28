"use client"

import { useState } from "react"
import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { useSessionToken, useSessionUser } from "@/lib/useAuth"
import { useMint } from "@/lib/useMint"
import { MintPanel } from "@/components/MintPanel"
import { naturreApi } from "@/lib/solana/client"
import { explorerUrl } from "@/lib/solana/config"
import { WalletLinkCard } from "@/components/WalletLinkCard"
import { ClanBadgeCard, ClanCollectionArt } from "@/components/ClanBadgeCard"
import { ipfsUrl } from "@/lib/ipfs"

const JOB_LABEL: Record<string, string> = {
  generating: "Generating artwork…",
  uploading: "Publishing to IPFS…",
  awaiting_review: "Awaiting Naturre review",
  ready: "Approved — ready to mint",
  minted: "Minted",
  failed: "Failed",
  rejected: "Rejected by reviewer",
}

export default function ClanIdentityPage() {
  const user = useSessionUser()
  const sessionToken = useSessionToken()
  const categories = useQuery(api.clan.listCategories, {}) ?? []
  const memberships = useQuery(api.clan.myMemberships, sessionToken ? { sessionToken } : "skip") ?? []
  const jobs = useQuery(api.clan.myGenerationJobs, sessionToken ? { sessionToken } : "skip") ?? []
  const linked = useQuery(api.wallets.myWallet, sessionToken ? { sessionToken } : "skip")
  const mint = useMint()
  const [generating, setGenerating] = useState<number | null>(null)
  const [genError, setGenError] = useState<string | null>(null)

  if (!user) return null

  async function generate(categoryId: number) {
    if (!sessionToken) return
    setGenError(null)
    setGenerating(categoryId)
    try {
      await naturreApi("/api/clan/generate", sessionToken, { categoryId })
    } catch (e: any) {
      setGenError(e.message)
    } finally {
      setGenerating(null)
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="font-[family-name:var(--font-syne)] text-2xl font-bold text-foreground">Clan Identity</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A permanent, non-transferable Solana badge recognising your Naturre clan. One per clan per account. You see the
          exact cost before you approve anything.
        </p>
      </div>

      <WalletLinkCard />

      {memberships.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-foreground">Your Clan Identities</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {memberships.map((m) => (
              <ClanBadgeCard key={m.asset} badge={m} linkedWallet={linked === undefined ? undefined : linked?.wallet ?? null} clanName={categories.find((x) => x.categoryId === m.categoryId)?.name} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-bold text-foreground">Clans</h2>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No clans are open yet.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {categories.map((c) => {
              const held = memberships.find((m) => m.categoryId === c.categoryId)
              const active = jobs.find((j) => j.categoryId === c.categoryId && !["failed", "rejected", "minted"].includes(j.status))
              return (
                <div key={c.categoryId} className="rounded-3xl border border-border bg-card p-5" data-testid={`clan-card-${c.name.toLowerCase()}`}>
                  {c.collectionUri && <ClanCollectionArt collectionUri={c.collectionUri} name={c.name} />}
                  <div className="flex items-center justify-between">
                    <div className="text-base font-bold text-foreground">{c.name}</div>
                    <span className="text-xs text-muted-foreground">{c.guardianTitle}</span>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {c.minted.toLocaleString()} / {c.maxSupply.toLocaleString()} minted · {c.remaining.toLocaleString()} remaining
                  </div>
                  <div className="mt-4">
                    {held ? (
                      held.status === "revoked" ? (
                        <span className="text-xs font-semibold text-red-500">Your recognition in this clan is revoked</span>
                      ) : (
                        <span className="text-xs font-semibold text-[#1db954]">You hold this Clan Identity</span>
                      )
                    ) : !c.enabled ? (
                      <span className="text-xs text-muted-foreground">Not open for minting</span>
                    ) : c.remaining === 0 ? (
                      <span className="text-xs text-muted-foreground">Fully minted</span>
                    ) : active ? (
                      <span className="text-xs text-muted-foreground">{JOB_LABEL[active.status] ?? active.status}</span>
                    ) : (
                      <button
                        onClick={() => generate(c.categoryId)}
                        disabled={generating !== null}
                        className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black disabled:opacity-50"
                      >
                        {generating === c.categoryId ? "Generating…" : "Generate my artwork"}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {genError && <p role="alert" className="mt-3 text-xs text-red-500">{genError}</p>}
      </section>

      {jobs.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-foreground">Artwork</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {jobs.map((j) => (
              <div key={j._id} className="rounded-3xl border border-border bg-card p-4">
                {j.imageCid ? (
                  <img src={ipfsUrl(j.imageCid) ?? undefined} alt={`${j.character} artwork`} className="mb-3 aspect-square w-full rounded-2xl object-cover" />
                ) : (
                  <div className="mb-3 flex aspect-square w-full items-center justify-center rounded-2xl bg-muted text-xs text-muted-foreground">No image</div>
                )}
                <div className="text-sm font-bold text-foreground">{j.character}</div>
                <div className="text-xs text-muted-foreground">{JOB_LABEL[j.status] ?? j.status}</div>
                <div className="mt-1 text-[10px] text-muted-foreground">
                  Attempt {j.attempt}
                </div>
                {j.error && <div className="mt-1 text-[11px] text-red-500">{j.error}</div>}
                {j.status === "ready" && (
                  <MintPanel id={j._id} label="Mint Clan Identity" path="/api/clan/mint-tx" body={{ jobId: j._id }} mint={mint} />
                )}
                {j.mintTx && (
                  <a className="mt-2 block text-[11px] text-[#1db954] hover:underline" href={explorerUrl("tx", j.mintTx)} target="_blank" rel="noopener noreferrer">
                    View mint transaction →
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
