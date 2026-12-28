"use client"

import { explorerUrl } from "@/lib/solana/config"
import { ipfsUrl, useIpfsJson } from "@/lib/ipfs"

export type ClanBadge = {
  asset: string
  categoryId: number
  serial: number
  wallet: string
  metadataUri: string
  status: string
  mintTx: string
}

const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`

/** A minted Clan Identity badge, rendered from its metadata URI (IPFS). */
export function ClanBadgeCard({ badge, clanName, linkedWallet }: { badge: ClanBadge; clanName?: string; linkedWallet?: string | null }) {
  const meta = useIpfsJson(badge.metadataUri)
  const img = ipfsUrl(meta.data?.image)
  const revoked = badge.status === "revoked"
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card" data-testid="clan-badge-card">
      <div className="relative aspect-square w-full bg-muted">
        {img ? (
          <img src={img} alt={meta.data?.name ?? "Clan Identity artwork"} className={`h-full w-full object-cover ${revoked ? "opacity-40 grayscale" : ""}`} />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
            {meta.loading ? "Loading artwork from IPFS…" : meta.error ?? "No artwork"}
          </div>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#1db954] backdrop-blur-md">
          Metaplex Core · Non-transferable
        </span>
        <span
          className={`absolute right-3 top-3 rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider backdrop-blur-md ${
            revoked ? "bg-red-500/80 text-white" : "bg-[#1db954]/80 text-black"
          }`}
        >
          {badge.status}
        </span>
      </div>
      <div className="space-y-1.5 p-4 text-xs">
        <div className="font-[family-name:var(--font-syne)] text-sm font-bold text-foreground">
          {meta.data?.name ?? `${clanName ?? `Clan ${badge.categoryId}`} #${String(badge.serial).padStart(4, "0")}`}
        </div>
        <div className="flex justify-between text-muted-foreground">
          <span>Badge NFT</span>
          <a href={explorerUrl("address", badge.asset)} target="_blank" rel="noopener noreferrer" className="font-mono font-bold text-[#1db954] hover:underline">
            {short(badge.asset)}
          </a>
        </div>
        {badge.mintTx && (
          <div className="flex justify-between text-muted-foreground">
            <span>Mint transaction</span>
            <a href={explorerUrl("tx", badge.mintTx)} target="_blank" rel="noopener noreferrer" className="font-mono font-bold text-[#1db954] hover:underline">
              {short(badge.mintTx)}
            </a>
          </div>
        )}
        <div className="flex justify-between text-muted-foreground">
          <span>Holder</span>
          <span className="font-mono text-foreground">{short(badge.wallet)}</span>
        </div>
        {revoked && <p className="text-red-500">Recognition revoked. Your membership history is kept.</p>}
        {linkedWallet !== undefined && linkedWallet !== badge.wallet && (
          <p className="text-[#f0a830]">Membership kept. This badge is not in your linked wallet.</p>
        )}
      </div>
    </div>
  )
}

/** Collection artwork for a clan, read from the collection metadata URI. */
export function ClanCollectionArt({ collectionUri, name }: { collectionUri: string; name: string }) {
  const meta = useIpfsJson(collectionUri)
  const img = ipfsUrl(meta.data?.image)
  return img ? (
    <img src={img} alt={`${name} character artwork`} className="mb-4 aspect-square w-full rounded-2xl object-cover" />
  ) : (
    <div className="mb-4 flex aspect-square w-full items-center justify-center rounded-2xl bg-muted p-4 text-center text-xs text-muted-foreground">
      {meta.loading ? "Loading artwork…" : meta.error ?? "No collection artwork"}
    </div>
  )
}
