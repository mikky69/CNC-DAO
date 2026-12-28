/**
 * Runs against a real local validator loaded with the real Metaplex Core
 * program (dumped from mainnet). Nothing here is mocked.
 *   npm run test:chain
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { spawn, type ChildProcess } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js"
import { addPlugin, burn, fetchCollectionV1, removePlugin, transfer, update, updatePlugin, type AssetV1 } from "@metaplex-foundation/mpl-core"
import { createSignerFromKeypair, publicKey, signerIdentity } from "@metaplex-foundation/umi"
import { fromWeb3JsKeypair } from "@metaplex-foundation/umi-web3js-adapters"
import { fetchAsset } from "@metaplex-foundation/mpl-core"
import { assetKeypair, buildMintTx, buildRefundTx, ensureCollection, findMintTransaction, openChain, readAssets, writeStatus, type Chain, type MintRequest } from "@/lib/server/core"

const PORT = 18899
const RPC = `http://127.0.0.1:${PORT}`
const SEED = "x".repeat(40)
const authority = Keypair.generate()
const alice = Keypair.generate()
const bob = Keypair.generate()
const treasury = Keypair.generate()
const FEE = { lamports: 10_000_000, treasury: treasury.publicKey.toBase58() }
let validator: ChildProcess
let ledger: string
let chain: Chain
let clan: string
let certs: string

/** The same Core client acting as another wallet. */
const as = (kp: Keypair) => {
  const c = openChain(RPC, kp)
  c.umi.use(signerIdentity(createSignerFromKeypair(c.umi, fromWeb3JsKeypair(kp))))
  return c.umi
}
const send = (b: { sendAndConfirm: Function }, kp: Keypair) => b.sendAndConfirm(as(kp), { confirm: { commitment: "confirmed" } })

async function request(over: Partial<MintRequest> = {}): Promise<MintRequest> {
  return {
    kind: "clan", asset: assetKeypair(SEED, "clan", "alice:1"), collection: clan, owner: alice.publicKey.toBase58(),
    name: "Terra Clan Identity", uri: "ipfs://bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
    attributes: [{ key: "clan", value: "Terra" }, { key: "status", value: "active" }],
    fee: FEE, recent: await chain.connection.getLatestBlockhash("confirmed"), ...over,
  }
}
async function submit(r: MintRequest, signer: Keypair) {
  const tx = Transaction.from(Buffer.from(await buildMintTx(chain, r), "base64"))
  tx.partialSign(signer)
  const signature = await chain.connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" })
  const res = await chain.connection.confirmTransaction({ signature, ...r.recent }, "confirmed")
  if (res.value.err) throw new Error(JSON.stringify(res.value.err))
  return signature
}
/** Runs a transaction that must fail inside a program and returns the reason. */
async function rejection(p: Promise<unknown>): Promise<string> {
  const e: any = await p.then(() => { throw new Error("UNEXPECTED SUCCESS") }, (e) => e)
  return `${e.message} ${(e.logs ?? e.transactionLogs ?? e.cause?.logs ?? []).join(" ")}`.replace(/\s+/g, " ")
}
const read = async (kp: Keypair) => (await readAssets(chain, [kp.publicKey.toBase58()], "confirmed")).assets[0]

beforeAll(async () => {
  ledger = mkdtempSync(path.join(tmpdir(), "naturre-chain-"))
  validator = spawn("solana-test-validator", [
    "--quiet", "--reset", "--ledger", ledger, "--rpc-port", String(PORT), "--faucet-port", "19900",
    "--gossip-port", "18001", "--dynamic-port-range", "18002-18040", "--ticks-per-slot", "8",
    "--bpf-program", "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d", "test/fixtures/mpl_core.so",
  ], { stdio: "ignore" })
  const c = new Connection(RPC, "confirmed")
  for (let i = 0; ; i++) {
    try { if ((await c.getSlot()) > 2) break } catch { /* starting */ }
    if (i > 80) throw new Error("validator did not start")
    await new Promise((r) => setTimeout(r, 500))
  }
  for (const k of [authority, alice, bob]) await c.confirmTransaction(await c.requestAirdrop(k.publicKey, 10 * LAMPORTS_PER_SOL), "confirmed")
  chain = openChain(RPC, authority)
  clan = (await ensureCollection(chain, assetKeypair(SEED, "collection", "clan:1"), "Naturre Terra", "ipfs://terra")).address
  certs = (await ensureCollection(chain, assetKeypair(SEED, "collection", "certificate"), "Naturre Tree Certificates", "ipfs://certs")).address
}, 90_000)

afterAll(() => {
  validator?.kill()
  if (ledger) rmSync(ledger, { recursive: true, force: true })
})

describe("Clan Identity on Metaplex Core", () => {
  const asset = assetKeypair(SEED, "clan", "alice:1")
  let state: AssetV1

  it("collection setup is idempotent", async () => {
    const again = await ensureCollection(chain, assetKeypair(SEED, "collection", "clan:1"), "Naturre Terra", "ipfs://terra")
    expect(again).toEqual({ address: clan, uri: "ipfs://terra", created: false })
  })

  it("cannot be submitted without the owner's wallet signature", async () => {
    const tx = Transaction.from(Buffer.from(await buildMintTx(chain, await request()), "base64"))
    expect(() => tx.serialize()).toThrow(/Signature verification failed|missing/i)
  })

  it("mints to the owner, who pays everything: Naturre's key pays nothing", async () => {
    const balance = (k: Keypair) => chain.connection.getBalance(k.publicKey, "confirmed")
    const [owner, naturre] = [await balance(alice), await balance(authority)]
    await submit(await request(), alice)
    expect(owner - (await balance(alice))).toBeGreaterThan(FEE.lamports)
    expect(await balance(authority)).toBe(naturre)
    expect(await read(asset)).toMatchObject({ owner: alice.publicKey.toBase58(), collection: clan, frozen: true })
    expect((await fetchCollectionV1(chain.umi, publicKey(clan))).numMinted).toBe(1)
    state = await fetchAsset(chain.umi, publicKey(asset.publicKey.toBase58()))
  })

  it("rejects transfer and burn by the holder", async () => {
    const collection = { publicKey: publicKey(clan) }
    expect(await rejection(send(transfer(as(alice), { asset: state, collection, newOwner: publicKey(bob.publicKey.toBase58()) }), alice))).toContain("permanent_freeze_delegate")
    expect(await rejection(send(burn(as(alice), { asset: state, collection }), alice))).toContain("permanent_freeze_delegate")
    expect(await read(asset)).toMatchObject({ owner: alice.publicKey.toBase58(), frozen: true })
  })

  it("not even Naturre's own key can transfer, burn, thaw, un-freeze or rewrite it", async () => {
    const u = chain.umi
    const a = publicKey(asset.publicKey.toBase58())
    const collection = { publicKey: publicKey(clan) }
    const attempts = {
      transfer: transfer(u, { asset: state, collection, newOwner: publicKey(bob.publicKey.toBase58()) }),
      burn: burn(u, { asset: state, collection }),
      thaw: updatePlugin(u, { asset: a, collection: collection.publicKey, plugin: { type: "PermanentFreezeDelegate", frozen: false } }),
      removeFreeze: removePlugin(u, { asset: a, collection: collection.publicKey, plugin: { type: "PermanentFreezeDelegate" } }),
      rewrite: update(u, { asset: state, collection, uri: "ipfs://other" }),
      addTransferDelegate: addPlugin(u, { asset: a, collection: collection.publicKey, plugin: { type: "PermanentTransferDelegate" } as any }),
    }
    const reasons: Record<string, RegExp> = {
      transfer: /permanent_freeze_delegate/, burn: /permanent_freeze_delegate/, thaw: /plugins have approved this operation/,
      removeFreeze: /Invalid Authority/, rewrite: /immutable_metadata/, addTransferDelegate: /permanent_transfer_delegate/,
    }
    for (const [name, b] of Object.entries(attempts)) {
      expect(await rejection(send(b, authority)), name).toMatch(reasons[name])
    }
    expect(await read(asset)).toMatchObject({ owner: alice.publicKey.toBase58(), frozen: true, uri: (await request()).uri })
  })

  it("refuses a second mint for the same account and clan, even to another wallet", async () => {
    expect(await rejection(submit(await request(), alice))).toContain("already in use")
    expect(await rejection(submit(await request({ owner: bob.publicKey.toBase58() }), bob))).toContain("already in use")
  })

  it("allows the same account to mint a different clan", async () => {
    await submit(await request({ asset: assetKeypair(SEED, "clan", "alice:2") }), alice)
  })

  it("only Naturre can write the status, and other attributes survive", async () => {
    await writeStatus(chain, asset.publicKey.toBase58(), clan, "revoked")
    expect(((await read(asset)) as any).attributes).toEqual([{ key: "clan", value: "Terra" }, { key: "status", value: "revoked" }])
    await expect(writeStatus(openChain(RPC, alice), asset.publicKey.toBase58(), clan, "active")).rejects.toThrow()
    await writeStatus(chain, asset.publicKey.toBase58(), clan, "restored")
    expect(await read(asset)).toMatchObject({ frozen: true, owner: alice.publicKey.toBase58() })
  })
})

describe("mint fee", () => {
  it("is taken with the mint, and not at all when the mint fails", async () => {
    const paid = assetKeypair(SEED, "clan", "bob:1")
    const balance = () => chain.connection.getBalance(treasury.publicKey, "confirmed")
    const before = await balance()
    await submit(await request({ asset: paid, owner: bob.publicKey.toBase58() }), bob)
    expect(await balance()).toBe(before + FEE.lamports)
    expect(await rejection(submit(await request({ asset: paid, owner: bob.publicKey.toBase58() }), bob))).toContain("already in use")
    expect(await balance()).toBe(before + FEE.lamports)
  })

  it("cannot be stripped from the transaction by the user", async () => {
    const asset = assetKeypair(SEED, "clan", "bob:2")
    const r = await request({ asset, owner: bob.publicKey.toBase58() })
    const tx = Transaction.from(Buffer.from(await buildMintTx(chain, r), "base64"))
    tx.instructions[0] = SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: bob.publicKey, lamports: 0 })
    tx.partialSign(bob)
    expect(() => tx.serialize()).toThrow()
    expect(await read(asset)).toBeNull()
  })
})

describe("Tree Certificate on Metaplex Core", () => {
  const asset = assetKeypair(SEED, "certificate", "tree-1")
  const addr = asset.publicKey.toBase58()
  const mint = async () => request({ kind: "certificate", asset, collection: certs, name: "Naturre Tree Certificate #000001", attributes: [{ key: "certificate_id", value: "NTR-CERT-000001" }, { key: "status", value: "active" }] })

  it("mints unfrozen", async () => {
    await submit(await mint(), alice)
    expect(await read(asset)).toMatchObject({ frozen: false, owner: alice.publicKey.toBase58() })
  })

  it("transfers to another wallet and the new holder is read from chain", async () => {
    const a = await fetchAsset(chain.umi, publicKey(addr))
    await send(transfer(as(alice), { asset: a, collection: { publicKey: publicKey(certs) }, newOwner: publicKey(bob.publicKey.toBase58()) }), alice)
    expect(await read(asset)).toMatchObject({ owner: bob.publicKey.toBase58() })
  })

  it("can never be issued twice for a tree, not even after the holder burns it", async () => {
    expect(await rejection(submit(await mint(), alice))).toContain("already in use")
    const a = await fetchAsset(chain.umi, publicKey(addr))
    await send(burn(as(bob), { asset: a, collection: { publicKey: publicKey(certs) } }), bob)
    expect(await read(asset)).toBe("burned")
    expect(await rejection(submit(await mint(), alice))).toContain("already in use")
  })

  it("finds the original mint and its exact payment from the asset address alone", async () => {
    const paid = assetKeypair(SEED, "clan", "bob:1").publicKey.toBase58()
    let found = null
    for (let i = 0; i < 40 && !found; i++) {
      found = await findMintTransaction(chain, paid)
      if (!found) await new Promise((r) => setTimeout(r, 500))
    }
    expect(found).toMatchObject({ wallet: bob.publicKey.toBase58(), treasury: FEE.treasury, feeLamports: FEE.lamports })
  })

  it("is not misled by a transaction that mentioned the address before the mint", async () => {
    const early = assetKeypair(SEED, "clan", "bob:early")
    const pay = SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: alice.publicKey, lamports: 1 })
    pay.keys.push({ pubkey: early.publicKey, isSigner: false, isWritable: false })
    await sendAndConfirmTransaction(chain.connection, new Transaction().add(pay), [bob], { commitment: "confirmed" })
    const signature = await submit(await request({ asset: early, owner: bob.publicKey.toBase58() }), bob)
    let found = null
    for (let i = 0; i < 40 && !found; i++) {
      found = await findMintTransaction(chain, early.publicKey.toBase58())
      if (!found) await new Promise((r) => setTimeout(r, 500))
    }
    expect(found).toMatchObject({ signature, wallet: bob.publicKey.toBase58(), feeLamports: FEE.lamports })
  })

  it("a status write to an unreadable asset fails instead of counting as done", async () => {
    await expect(writeStatus(chain, Keypair.generate().publicKey.toBase58(), clan, "revoked")).rejects.toThrow("could not be read")
  })
})

describe("fee refund", () => {
  const build = async (asset: string) =>
    buildRefundTx(chain, { asset, treasury: FEE.treasury, to: bob.publicKey.toBase58(), lamports: 1_000_000, recent: await chain.connection.getLatestBlockhash("confirmed") })

  it("cannot be sent without the treasury wallet, and cannot be altered", async () => {
    const { transaction } = await build("A")
    expect(() => transaction.serialize()).toThrow(/Signature verification failed|missing/i)
    transaction.instructions[0] = SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: alice.publicKey, lamports: 9_000_000 })
    transaction.partialSign(treasury)
    expect(() => transaction.serialize()).toThrow()
  })

  it("has a signature known in advance and pays only once however often it is sent", async () => {
    const { transaction, signature } = await build("A")
    transaction.partialSign(treasury)
    const before = await chain.connection.getBalance(bob.publicKey, "confirmed")
    const raw = transaction.serialize()
    expect(await chain.connection.sendRawTransaction(raw)).toBe(signature)
    await chain.connection.confirmTransaction(signature, "confirmed")
    await chain.connection.sendRawTransaction(raw, { skipPreflight: true }).catch(() => {})
    expect(await rejection(chain.connection.sendRawTransaction(raw))).toContain("already been processed")
    expect(await chain.connection.getBalance(bob.publicKey, "confirmed")).toBe(before + 1_000_000)
  })

  it("two equal refunds for different NFTs are different transactions", async () => {
    const recent = await chain.connection.getLatestBlockhash("confirmed")
    const one = (asset: string) => buildRefundTx(chain, { asset, treasury: FEE.treasury, to: bob.publicKey.toBase58(), lamports: 5, recent }).signature
    expect(one("A")).not.toBe(one("B"))
  })
})
