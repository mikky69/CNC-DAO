/**
 * Live end-to-end check without a browser: calls the real API route handlers
 * against a real Convex deployment, IPFS node and Solana cluster. Nothing is
 * mocked. Test users sign with keys generated here.
 *
 *   npm run nft:setup
 *   npm run test:live        localnet or devnet; the mint authority needs about 0.2 SOL
 *
 * The mint authority funds the test wallets and gets their leftovers back.
 * QA_TREASURY_KEYPAIR (path) is needed for the refund checks. QA_CONVEX_DIR (the
 * folder holding a throwaway .convex database) is needed for the supply cap check,
 * which replaces the clanCategories table there.
 * Creates clearly labelled test accounts, so point it at a test database. On a
 * fresh database it bootstraps a test super admin. If one exists already, set
 * QA_ADMIN_EMAIL and QA_ADMIN_PASSWORD to a super admin account.
 */
import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js"
import { PNG } from "pngjs"
import { ed25519 } from "@noble/curves/ed25519"
import bs58 from "bs58"
import { burn, fetchAsset, fetchCollectionV1, transfer } from "@metaplex-foundation/mpl-core"
import { publicKey } from "@metaplex-foundation/umi"
import { api } from "../../convex/_generated/api"
import type { Id } from "../../convex/_generated/dataModel"
import { convex } from "../../lib/server/context"
import { openChain, readAssets } from "../../lib/server/core"
import { serverEnv } from "../../lib/server/env"
import { collectionKeypair, mintChain, reconcile } from "../../lib/server/mint"
import { signAndSendMint, signAndSendRefund } from "../../lib/solana/client"
import { POST as generate } from "../../app/api/clan/generate/route"
import { POST as clanMint } from "../../app/api/clan/mint-tx/route"
import { GET as verifyCertificate } from "../../app/api/certificates/verify/route"
import { POST as certMint } from "../../app/api/certificates/mint-tx/route"
import { POST as submitTree } from "../../app/api/trees/submit/route"
import { POST as confirmTx } from "../../app/api/tx/confirm/route"
import { POST as nftStatus } from "../../app/api/admin/nft-status/route"
import { POST as refund } from "../../app/api/admin/refund/route"

const env = serverEnv()
if (env.cluster === "mainnet-beta") throw new Error("Never run this on mainnet-beta")
const c = convex(env)
const connection = new Connection(env.rpcUrl, "confirmed")
const run = randomBytes(3).toString("hex")
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let failed = 0
let passed = 0
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail === undefined ? "" : `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`)
}

type User = { id: Id<"users">; email: string; token: string; key: Keypair }
async function user(name: string): Promise<User> {
  const email = `${name}+${run}@naturre-qa.test`
  const r = await c.mutation(api.users.register, { email, password: randomBytes(12).toString("hex"), name: `QA ${name}` })
  const key = Keypair.generate()
  const wallet = key.publicKey.toBase58()
  const ch = await c.mutation(api.wallets.requestLinkChallenge, { sessionToken: r.sessionToken, wallet })
  await c.mutation(api.wallets.verifyLink, { sessionToken: r.sessionToken, wallet, nonce: ch.nonce, signature: sign(key, ch.message) })
  return { id: r.user._id, email, token: r.sessionToken, key }
}
const sign = (k: Keypair, m: string) => bs58.encode(ed25519.sign(new TextEncoder().encode(m), k.secretKey.slice(0, 32)))

async function call(handler: (r: Request) => Promise<Response>, u: { token: string } | null, body: unknown, attempt = 1): Promise<{ status: number; body: any }> {
  const res = await handler(
    new Request("http://localhost/api", { method: "POST", headers: u ? { authorization: `Bearer ${u.token}` } : {}, body: JSON.stringify(body) }),
  )
  // 503 = a service could not be reached: try again, as a user would.
  if (res.status === 503 && attempt < 6) {
    console.log(`  (${(await res.json()).error} Retrying.)`)
    await sleep(8000)
    return call(handler, u, body, attempt + 1)
  }
  return { status: res.status, body: (await res.json()) as any }
}

/** Signs like a wallet and keeps the raw bytes, so they can be replayed. */
const walletOf = (key: Keypair, sent: Buffer[] = []) => ({
  publicKey: key.publicKey,
  signTransaction: async <T extends Transaction>(tx: T) => {
    tx.partialSign(key)
    sent.push(tx.serialize())
    return tx
  },
})

async function until<T>(read: () => Promise<{ body: { status: T; error?: string } }>, pending: T, resend: () => Promise<void>) {
  for (let i = 0; i < 40; i++) {
    const { body } = await read()
    if (body.status !== pending) return body.status ?? body.error
    await resend()
    await sleep(2500)
  }
  return "timeout"
}

async function mint(u: User, prepared: any) {
  const sent: Buffer[] = []
  const { signature, resend } = await signAndSendMint(connection, walletOf(u.key, sent), prepared.transaction, prepared.quote.feeLamports)
  const status = await until(() => call(confirmTx, u, { mintRecordId: prepared.mintRecordId, signature }), "pending", resend)
  return { signature, status, raw: sent[0] }
}
/** The reason the network gave for refusing a transaction. */
const refused = (p: Promise<unknown>) => p.then(() => "ACCEPTED", (e) => `${e.message} ${(e.logs ?? []).join(" ")}`)
const balance = (k: PublicKey) => connection.getBalance(k, "finalized")
const ipfsCat = async (uri: string) => {
  if (env.ipfs.provider !== "kubo") throw new Error("These checks read files back from a Kubo node")
  return Buffer.from(await (await fetch(`${env.ipfs.apiUrl}/api/v0/cat?arg=${uri.replace("ipfs://", "")}`, { method: "POST" })).arrayBuffer())
}

const chain = mintChain(env)
const send = (from: Keypair, to: PublicKey, lamports: number) =>
  sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports })), [from])

const convexCli = (...args: string[]) =>
  execFileSync("npx", ["convex", ...args], { env: { ...process.env, CONVEX_AGENT_MODE: "anonymous" }, cwd: process.env.QA_CONVEX_DIR, stdio: ["ignore", "ignore", "inherit"] })

async function signInAdmin(): Promise<{ token: string }> {
  const { QA_ADMIN_EMAIL: email, QA_ADMIN_PASSWORD: password } = process.env
  if (email && password) {
    const res = await c.mutation(api.users.login, { email, password })
    if (!res.ok) throw new Error(`QA admin sign-in failed: ${res.error}`)
    return { token: res.sessionToken }
  }
  const u = await user("admin")
  convexCli("run", "bootstrap:bootstrapSuperAdmin", JSON.stringify({ email: u.email }))
  return u
}

/** Artwork → review → quote → wallet signature → recorded mint, with every shortcut refused on the way. */
async function clanJourney(member: User, other: User, admin: { token: string }, categoryId: number, name: string) {
  console.log(`\n— ${name} Clan Identity`)
  const art = await call(generate, member, { categoryId })
  check(`${name} artwork generated and stored`, art.status === 200 && art.body.status === "awaiting_review", art.body.error ?? art.body.imageCid)
  const meta = JSON.parse((await ipfsCat(art.body.metadataUri)).toString())
  const image = await ipfsCat(meta.image)
  const png = PNG.sync.read(image)
  check(`${name} image read back from storage is an intact PNG`, png.width >= 1024 && png.height >= 1024, `${png.width}x${png.height}, ${Math.round(image.length / 1024)} KB`)
  check(
    `${name} metadata names its clan and matches the image`,
    meta.name === `${name} Clan Identity` && meta.attributes.some((a: any) => a.trait_type === "Clan" && a.value === name) &&
      meta.properties.files[0].sha256 === createHash("sha256").update(image).digest("hex"),
  )
  const body = { jobId: art.body.jobId }
  check("cannot mint before review", (await call(clanMint, member, body)).status === 409)
  await c.mutation(api.clan.reviewJob, { sessionToken: admin.token, jobId: art.body.jobId, approve: true })
  check("cannot mint someone else's artwork", (await call(clanMint, other, body)).status === 404)

  const [before, authorityBefore, treasuryBefore] = [await balance(member.key.publicKey), await balance(chain.authority.publicKey), await balance(new PublicKey(env.treasury!))]
  const quote = await call(clanMint, member, { ...body, feeLamports: 1, wallet: other.key.publicKey.toBase58(), userId: other.id })
  check("quote ignores a fee, wallet or user sent by the browser", quote.status === 200 && quote.body.quote.feeLamports > 1, quote.body.error ?? quote.body.quote)
  const dollars = (quote.body.quote.feeLamports / LAMPORTS_PER_SOL) * quote.body.quote.solUsd
  check("fee is $1 at the live SOL price", Math.abs(dollars - 1) < 0.0001, `$${dollars.toFixed(6)}`)

  const stripped = Transaction.from(Buffer.from(quote.body.transaction, "base64"))
  stripped.instructions[0] = SystemProgram.transfer({ fromPubkey: member.key.publicKey, toPubkey: member.key.publicKey, lamports: 0 })
  stripped.partialSign(member.key)
  check("network refuses the mint with the fee removed", /signature/i.test(await refused(connection.sendRawTransaction(stripped.serialize({ verifySignatures: false, requireAllSignatures: false })))))

  const second = await call(clanMint, member, body)
  const minted = await mint(member, quote.body)
  check(`${name} minted and confirmed from chain`, minted.status === "confirmed", minted.signature)
  check("member paid exactly the quote", before - (await balance(member.key.publicKey)) === quote.body.quote.totalLamports, `${quote.body.quote.totalLamports} lamports`)
  check("treasury received exactly the fee", (await balance(new PublicKey(env.treasury!))) - treasuryBefore === quote.body.quote.feeLamports)
  check("Naturre's key paid nothing", (await balance(chain.authority.publicKey)) === authorityBefore)
  check("network refuses the same transaction again", /already been processed|Blockhash not found/i.test(await refused(connection.sendRawTransaction(minted.raw))))
  check("network refuses a second signed quote for the same badge", /already in use|0x0|Blockhash/i.test(await refused(signAndSendMint(connection, walletOf(member.key), second.body.transaction, second.body.quote.feeLamports))))
  check("confirming twice records it once", (await call(confirmTx, member, { mintRecordId: quote.body.mintRecordId, signature: minted.signature })).body.status === "confirmed")
  const again = await call(generate, member, { categoryId })
  check("second badge in the same clan refused", again.status === 400, again.body.error)
  return quote.body.asset as string
}

async function main() {
  if (!env.treasury) throw new Error("Set MINT_FEE_TREASURY first")
  const start = await balance(chain.authority.publicKey)
  const admin = await signInAdmin()
  const [planter, h1, h2, buyer] = [await user("planter"), await user("heroA"), await user("heroB"), await user("buyer")]
  for (const h of [h1, h2]) await c.mutation(api.users.setUserRole, { sessionToken: admin.token, userId: h.id, role: "nature_hero" })
  await send(chain.authority, planter.key.publicKey, 0.09 * LAMPORTS_PER_SOL)

  console.log("— Access and failures")
  check("signed-out request refused", (await call(generate, null, { categoryId: 1 })).status === 401)
  if (env.ipfs.provider === "kubo") {
    const { apiUrl } = env.ipfs
    env.ipfs.apiUrl = "http://127.0.0.1:9"
    const broken = await call(generate, planter, { categoryId: 1 })
    env.ipfs.apiUrl = apiUrl
    const jobs = await c.query(api.clan.myGenerationJobs, { sessionToken: planter.token })
    check("storage failure is reported, and the job is closed so the user can retry", broken.status === 502 && jobs[0]?.status === "failed", broken.body.error)
  }

  const terra = await clanJourney(planter, buyer, admin, 1, "Terra")
  const sylva = await clanJourney(planter, buyer, admin, 2, "Sylva")

  console.log("\n— Clan Identity after minting")
  const collection = (kind: "clan" | "certificate", id?: number) => ({ publicKey: publicKey(collectionKeypair(env, kind, id).publicKey.toBase58()) })
  const newOwner = publicKey(buyer.key.publicKey.toBase58())
  for (const [asset, id] of [[terra, 1], [sylva, 2]] as const) {
    const args = { asset: await fetchAsset(chain.umi, publicKey(asset)), collection: collection("clan", id) }
    const holder = openChain(env.rpcUrl, planter.key).umi
    check("holder cannot transfer the badge", /permanent_freeze|Invalid Authority/i.test(await refused(transfer(holder, { ...args, newOwner }).sendAndConfirm(holder))))
    check("holder cannot burn the badge", /permanent_freeze|Invalid Authority/i.test(await refused(burn(holder, args).sendAndConfirm(holder))))
    check("Naturre's key cannot transfer it either", /permanent_freeze|Invalid Authority/i.test(await refused(transfer(chain.umi, { ...args, newOwner }).sendAndConfirm(chain.umi))))
  }
  const status = (asset: string, action: string, u: { token: string } = admin, kind = "clan") => call(nftStatus, u, { kind, asset, action, reasonCode: 1, caseRef: "QA-1" })
  const onChainStatus = async (asset: string) => ((await readAssets(chain, [asset], "confirmed")).assets[0] as any).attributes.find((a: any) => a.key === "status").value
  check("ordinary users cannot revoke", (await status(terra, "revoke", buyer)).status === 400)
  check("restoring a badge that is not revoked is refused", (await status(terra, "restore")).status === 400)
  const pair = await Promise.all([status(terra, "revoke"), status(terra, "revoke")])
  check("two revocations at once: one succeeds, one is refused", pair.map((r) => r.status).sort().join() === "200,400")
  await status(sylva, "revoke")
  for (const asset of [terra, sylva]) check("revocation written on chain", (await onChainStatus(asset)) === "revoked")

  console.log("\n— Tree Certificate")
  const picture = PNG.sync.write(Object.assign(new PNG({ width: 2, height: 2 }), { data: randomBytes(16) }))
  const newTree = async (u = planter) => (await c.mutation(api.trees.register, {
    sessionToken: u.token, name: `QA tree ${run}`, species: "Neem", location: "Lagos, Nigeria", lat: 6.5244321, lng: 3.3792123, plantingDate: "2026-12-01",
    imageUrl: `data:image/png;base64,${picture.toString("base64")}`,
  }))!
  const tree = await newTree()
  const treeId = tree._id
  check("submission needs evidence", (await call(submitTree, planter, { treeId })).status === 409)
  const photo = randomBytes(2048)
  const attach = async (id: Id<"trees">, u = planter, body = photo) => {
    const upload = await fetch(await c.mutation(api.trees.generateEvidenceUploadUrl, { sessionToken: u.token }), { method: "POST", headers: { "Content-Type": "image/png" }, body })
    return c.mutation(api.trees.attachEvidence, { sessionToken: u.token, treeId: id, storageId: (await upload.json()).storageId })
  }
  await attach(treeId)
  check("the same photo cannot support a second tree", /already been used/.test(await attach((await newTree())._id).then(() => "", (e) => String(e.data))))
  const files = async () => (await c.query(api.server.listUploadsToCheck, { serverSecret: env.serverSecret, limit: 1000 })).length
  const filesBefore = await files()
  check("tree submitted for review", (await call(submitTree, planter, { treeId })).body.status === "submitted")
  check("nothing is published before approval", (await files()) === filesBefore)
  check("the same tree cannot be submitted twice", (await call(submitTree, planter, { treeId })).status === 409)
  const queued = (await c.query(api.trees.listPending, { sessionToken: h1.token })).find((t) => t._id === treeId)!
  check("a hero sees the exact location to visit", queued.lat === 6.5244321)
  const vote = async (h: User, id = treeId) => {
    const ch = await c.mutation(api.trees.requestReview, { sessionToken: h.token, treeId: id, approve: true, notes: "QA visit" })
    return c.mutation(api.trees.submitReview, { sessionToken: h.token, treeId: id, nonce: ch.nonce, signature: sign(h.key, ch.message) })
  }
  check("the planter cannot approve", /tree:review/.test(await vote(planter).then(() => "", (e) => String(e.data))))
  await vote(h1)
  check("one hero cannot approve twice", /already reviewed/.test(await vote(h1).then(() => "", (e) => String(e.data))))
  const early = await call(certMint, planter, { treeId })
  check("one approval is not enough", early.status === 400, early.body.error)
  check("a second hero verifies the tree", (await vote(h2)).status === "verified")
  const outsiderTree = (await newTree(buyer))._id
  await attach(outsiderTree, buyer, randomBytes(2048))
  await call(submitTree, buyer, { treeId: outsiderTree })
  for (const h of [h1, h2]) await vote(h, outsiderTree)
  const noClan = await call(certMint, buyer, { treeId: outsiderTree })
  check("no certificate without a Clan Identity", noClan.status === 400 && /Mint your Clan Identity first/.test(noClan.body.error), noClan.body.error)
  const barred = await call(certMint, planter, { treeId })
  check("no certificate while every Clan Identity is revoked", barred.status === 400 && /revoked/.test(barred.body.error), barred.body.error)
  check("restoration written on chain", (await status(terra, "restore")).body.onChain && (await onChainStatus(terra)) === "restored")
  check("cannot certify someone else's tree", (await call(certMint, buyer, { treeId })).status === 400)
  const certQuote = await call(certMint, planter, { treeId })
  check("certificate quote", certQuote.status === 200, certQuote.body.error ?? certQuote.body.quote)
  const cert = await mint(planter, certQuote.body)
  check("Tree Certificate minted and confirmed from chain", cert.status === "confirmed", cert.signature)
  check("second certificate for the tree refused", (await call(certMint, planter, { treeId })).status === 400)
  const certificate = certQuote.body.asset as string
  const record = (await c.query(api.certificates.get, { ref: certificate }))!
  const certMeta = JSON.parse((await ipfsCat(record.metadataUri)).toString())
  const treeMeta = JSON.parse((await ipfsCat(certMeta.properties.naturre.treeMetadata)).toString())
  const trait = (k: string) => certMeta.attributes.find((a: any) => a.trait_type === k)?.value
  check(
    "published certificate has every required public field",
    trait("Certificate ID") === record.certificateId && trait("Tree ID") === tree.treeIdBytesHex && trait("Species") === "Neem" && trait("Region") === "Lagos, Nigeria" &&
      trait("Planting Date") === "2026-12-01" && trait("Verified At") && trait("Nature Hero Approvals") === 2 && treeMeta.evidenceHash && treeMeta.location.lat === 6.5 &&
      (await ipfsCat(certMeta.image)).equals(picture),
  )
  const published = JSON.stringify([certMeta, treeMeta])
  check("published metadata has no email, precise GPS or user id", !new RegExp(`${planter.email}|6\\.52|3\\.37|${planter.id}`).test(published))
  const certOwner = openChain(env.rpcUrl, planter.key).umi
  await transfer(certOwner, { asset: await fetchAsset(chain.umi, publicKey(certificate)), collection: collection("certificate"), newOwner }).sendAndConfirm(certOwner, { confirm: { commitment: "finalized" } })
  const report = await reconcile(env, c)
  check("certificate transferred; records follow the new owner", (await c.query(api.certificates.mine, { sessionToken: buyer.token })).some((x) => x.asset === certificate), report)

  console.log("\n— Certificate owner and lifecycle")
  await send(chain.authority, buyer.key.publicKey, 0.03 * LAMPORTS_PER_SOL)
  const buyerUmi = openChain(env.rpcUrl, buyer.key).umi
  await transfer(buyerUmi, { asset: await fetchAsset(chain.umi, publicKey(certificate)), collection: collection("certificate"), newOwner: publicKey(h1.key.publicKey.toBase58()) }).sendAndConfirm(buyerUmi, { confirm: { commitment: "finalized" } })
  const lookup = async (ref: string) => (await (await verifyCertificate(new Request(`http://localhost/api/certificates/verify?ref=${ref}`))).json()) as any
  const seen = await lookup(record.certificateId)
  check("public lookup shows the live owner without waiting for the reconciler", seen.chain?.owner === h1.key.publicKey.toBase58() && seen.chain.genuine, seen.error)
  check("a former holder no longer holds it in the app", !(await c.query(api.certificates.mine, { sessionToken: buyer.token })).some((x) => x.asset === certificate))
  check("lookup of an unknown certificate is refused", /No Naturre certificate/.test((await lookup("NTR-CERT-999999")).error))
  const life = async (action: string, expected = action) => {
    const r = await status(certificate, action, admin, "certificate")
    check(`certificate ${action}: written on chain as ${expected}`, r.body.onChain && (await onChainStatus(certificate)) === expected, r.body.error)
  }
  await life("at_risk")
  await life("revoke", "revoked")
  await life("restore", "at_risk")
  await life("deceased")
  check("a deceased tree cannot be made active again", (await status(certificate, "active", admin, "certificate")).status === 400)
  check("replaced is refused until the planter submits the new tree", (await status(certificate, "replaced", admin, "certificate")).status === 400)
  const successor = (await newTree())._id
  await attach(successor, planter, randomBytes(2048))
  await call(submitTree, planter, { treeId: successor, replacesTreeId: treeId })
  await life("replaced")
  const past = (await c.query(api.certificates.get, { ref: certificate }))!
  check("the original record and all 5 changes are kept, each with its transaction", past.treeIdHex === tree.treeIdBytesHex && past.history.length === 5 && past.history.every((h) => h.txSignature))

  if (process.env.QA_TREASURY_KEYPAIR) {
    console.log("\n— Refund of the Terra fee")
    const treasury = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.QA_TREASURY_KEYPAIR, "utf8"))))
    const ask = (u: { token: string }, over = {}) => call(refund, u, { asset: terra, reasonCode: 1, caseRef: "QA-R1", ...over })
    check("ordinary users cannot refund", (await ask(planter)).status === 400)
    check("a refund needs a reason", (await ask(admin, { caseRef: "" })).status === 400)
    const [both, twin] = await Promise.all([ask(admin), ask(admin)])
    check("two refunds requested at once: only one is prepared", [both.status, twin.status].filter((s) => s === 200).length === 1, [both.status, twin.status])
    const prepared = both.status === 200 ? both.body : twin.body
    check("a second refund is refused while one is open", (await ask(admin)).status === 409)
    const unsigned = Transaction.from(Buffer.from(prepared.transaction, "base64"))
    check("network refuses it without the treasury signature", /signature/i.test(await refused(connection.sendRawTransaction(unsigned.serialize({ requireAllSignatures: false, verifySignatures: false })))))
    const [was, sent] = [await balance(planter.key.publicKey), [] as Buffer[]]
    const { signature, resend } = await signAndSendRefund(connection, walletOf(treasury, sent), prepared)
    const done = await until(() => call(refund, admin, { asset: terra, confirm: true }), "open", resend)
    check("refund signed by the treasury and confirmed from chain", done === "paid", signature)
    check("the payer got exactly the fee back", (await balance(planter.key.publicKey)) - was === prepared.lamports, `${prepared.lamports} lamports`)
    check("network refuses the refund again", /already been processed|Blockhash not found/i.test(await refused(connection.sendRawTransaction(sent[0]))))
    const again = await ask(admin)
    check("a second refund is refused for good", again.status === 409, again.body.error)
    check("a refund does not reopen the mint", (await call(generate, planter, { categoryId: 1 })).status === 400)
  }

  console.log("\n— Records and wallet change")
  const rows = await c.query(api.clan.gallery, { limit: 100 })
  const chainRows = (await readAssets(chain, [terra, sylva, certificate])).assets as any[]
  const certRow = (await c.query(api.certificates.get, { ref: certificate }))!
  const stored = [...[terra, sylva].map((a) => rows.find((x) => x.asset === a)!).map((x) => [x.wallet, x.metadataUri, x.status]), [certRow.currentHolder, certRow.metadataUri, certRow.status]]
  const real = chainRows.map((a) => [a.owner, a.uri, a.attributes.find((t: any) => t.key === "status").value])
  check("backend owner, metadata and status match the chain for all three NFTs", JSON.stringify(stored) === JSON.stringify(real), JSON.stringify(stored) === JSON.stringify(real) ? undefined : { stored, real })
  const wallet2 = Keypair.generate()
  const address = wallet2.publicKey.toBase58()
  const ch = await c.mutation(api.wallets.requestLinkChallenge, { sessionToken: planter.token, wallet: address })
  await c.mutation(api.wallets.verifyLink, { sessionToken: planter.token, wallet: address, nonce: ch.nonce, signature: sign(wallet2, ch.message) })
  const relinked = await call(generate, planter, { categoryId: 1 })
  const kept = await c.query(api.clan.myMemberships, { sessionToken: planter.token })
  check("a new wallet keeps the membership and gets no second badge", relinked.status === 400 && kept.length === 2, relinked.body.error)

  if (process.env.QA_CONVEX_DIR) {
    console.log("\n— Supply cap against the network's own counter")
    const counter = async () => (await fetchCollectionV1(chain.umi, collection("clan", 1).publicKey, { commitment: "finalized" })).numMinted
    const cap = (await counter()) + 1
    const dir = mkdtempSync(path.join(tmpdir(), "naturre-cap-"))
    const file = path.join(dir, "clans.jsonl")
    writeFileSync(file, (await c.query(api.clan.listCategories, {})).map(({ remaining: _r, ...x }) => JSON.stringify({ ...x, updatedAt: "", maxSupply: x.categoryId === 1 ? cap : x.maxSupply })).join("\n"))
    convexCli("import", "--table", "clanCategories", "--replace", "--yes", file)
    rmSync(dir, { recursive: true })
    const ready = async (u: User) => {
      const { body } = await call(generate, u, { categoryId: 1 })
      await c.mutation(api.clan.reviewJob, { sessionToken: admin.token, jobId: body.jobId, approve: true })
      return { jobId: body.jobId }
    }
    const [first, late] = [await ready(buyer), await ready(h2)]
    const lastPlace = await call(clanMint, buyer, first)
    check(`the last of ${cap} places is offered`, lastPlace.status === 200, lastPlace.body.error)
    const crowded = await call(clanMint, h2, late)
    check("nobody else is offered a transaction while it is open", crowded.status === 400 && /fully minted/.test(crowded.body.error), crowded.body.error)
    check("the last place is minted", (await mint(buyer, lastPlace.body)).status === "confirmed")
    const full = await call(clanMint, h2, late)
    check("the clan is closed at its cap", full.status === 400 && /fully minted/.test(full.body.error) && (await counter()) === cap, full.body.error)
  }

  await send(buyer.key, chain.authority.publicKey, (await connection.getBalance(buyer.key.publicKey, "confirmed")) - 5000)
  await send(planter.key, chain.authority.publicKey, (await connection.getBalance(planter.key.publicKey, "confirmed")) - 5000)
  for (const [label, k] of [["Terra", collection("clan", 1)], ["Sylva", collection("clan", 2)], ["Certificates", collection("certificate")]] as const) {
    console.log(`${label}: ${(await fetchCollectionV1(chain.umi, k.publicKey)).numMinted} minted on chain`)
  }
  console.log(`mint authority: ${(await connection.getBalance(chain.authority.publicKey, "confirmed")) / 1e9} SOL left, was ${start / 1e9}`)
  console.log(`assets: terra ${terra} · sylva ${sylva} · certificate ${certificate}`)
  console.log(failed ? `\n${failed} check(s) FAILED` : `\nAll ${passed} live checks passed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => {
  console.error(e.data ?? e)
  process.exit(1)
})
