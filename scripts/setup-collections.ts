/**
 * Creates the three Naturre collections on Metaplex Core (Terra, Sylva, Tree
 * Certificates) and registers the clans in Convex. Safe to run again: existing
 * collections are kept.
 *   npm run nft:setup
 */
import { api } from "../convex/_generated/api"
import { categoryArt, loadTemplates, manifest } from "../lib/server/artwork"
import { convex } from "../lib/server/context"
import { ensureCollection } from "../lib/server/core"
import { serverEnv } from "../lib/server/env"
import { ipfsProvider } from "../lib/server/ipfs"
import { collectionKeypair, mintChain } from "../lib/server/mint"

async function main() {
  const env = serverEnv()
  if (env.cluster === "mainnet-beta" && process.argv[2] !== "--mainnet") throw new Error("Refusing mainnet-beta without --mainnet (see docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md)")
  const c = convex(env)
  const chain = mintChain(env)
  const ipfs = ipfsProvider(env)
  const authority = chain.authority.publicKey
  const before = await chain.connection.getBalance(authority, "confirmed")
  console.log(`cluster ${env.cluster} · mint authority ${authority.toBase58()} · balance ${before / 1e9} SOL`)

  for (const id of Object.keys(manifest.categories).map(Number)) {
    const art = categoryArt(id)
    const [template] = await loadTemplates(art)
    const image = await ipfs.uploadFile(template.bytes, `${art.name}.png`, "image/png")
    const meta = await ipfs.uploadJson(
      { name: `Naturre ${art.name}`, symbol: art.name.toUpperCase(), description: `Naturre ${art.name} Clan Identity. ${art.guardianTitle}. Permanent and non-transferable.`, image: image.uri },
      `naturre-${art.name}`,
    )
    const col = await ensureCollection(chain, collectionKeypair(env, "clan", id), `Naturre ${art.name}`, meta.uri)
    await c.mutation(api.server.upsertCategory, {
      serverSecret: env.serverSecret, categoryId: id, name: art.name, symbol: art.name.toUpperCase(), guardianTitle: art.guardianTitle, collection: col.address, collectionUri: col.uri,
    })
    console.log(`${art.name}: ${col.address} ${col.created ? "created" : "already exists"}`)
  }
  const meta = await ipfs.uploadJson(
    { name: "Naturre Tree Certificates", symbol: "NTRCERT", description: "Certificates for tree plantings verified by two independent Naturre Nature Heroes." },
    "naturre-certificates",
  )
  const col = await ensureCollection(chain, collectionKeypair(env, "certificate"), "Naturre Tree Certificates", meta.uri)
  console.log(`Tree Certificates: ${col.address} ${col.created ? "created" : "already exists"}`)
  // Minting reads collections at finalized commitment, so do not report success earlier.
  while (!(await chain.connection.getAccountInfo(collectionKeypair(env, "certificate").publicKey, "finalized"))) await new Promise((r) => setTimeout(r, 1000))
  console.log(`spent ${(before - (await chain.connection.getBalance(authority, "confirmed"))) / 1e9} SOL`)
}
main().catch((e) => {
  console.error(e.data ?? e.message)
  process.exit(1)
})
