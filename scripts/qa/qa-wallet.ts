/**
 * QA-only Wallet Standard wallet for browser automation (localnet/devnet).
 *
 * The page sees a normal Wallet Standard wallet ("Naturre QA Wallet") that the
 * existing wallet adapter discovers like Phantom. Every signature is produced
 * in the Node test process via `page.exposeFunction`; the secret key never
 * enters the page. Not part of the application bundle.
 */
import type { BrowserContext } from "playwright-core"
import { Keypair, VersionedTransaction, Transaction } from "@solana/web3.js"
import { ed25519 } from "@noble/curves/ed25519"
import bs58 from "bs58"

export type QaWalletControl = { setSigner(k: Keypair): Promise<void>; current(): Keypair; signed: string[] }

export async function installQaWallet(ctx: BrowserContext, initial: Keypair, chain: "solana:localnet" | "solana:devnet"): Promise<QaWalletControl> {
  let signer = initial
  const signed: string[] = []
  const bs58enc = (b: Uint8Array) => bs58.encode(b)
  await ctx.exposeBinding("__qaWalletSign", async (_src, kind: "tx" | "msg", b64: string) => {
    const bytes = Buffer.from(b64, "base64")
    if (kind === "msg") return Buffer.from(ed25519.sign(bytes, signer.secretKey.slice(0, 32))).toString("base64")
    // Transactions: partial-sign, preserving server (attestor/asset) signatures.
    try {
      const vtx = VersionedTransaction.deserialize(bytes)
      vtx.sign([signer])
      signed.push(bs58enc(vtx.signatures[0]))
      return Buffer.from(vtx.serialize()).toString("base64")
    } catch {
      const tx = Transaction.from(bytes)
      tx.partialSign(signer)
      if (tx.signatures[0]?.signature) signed.push(bs58enc(tx.signatures[0].signature))
      return tx.serialize({ requireAllSignatures: false }).toString("base64")
    }
  })
  await ctx.exposeBinding("__qaWalletPubkey", async () => ({ address: signer.publicKey.toBase58(), bytes: Array.from(signer.publicKey.toBytes()) }))

  // tsx/esbuild (keepNames) wraps functions in __name(); serialized functions need it in the page.
  await ctx.addInitScript("globalThis.__name = globalThis.__name || ((f) => f)")
  await ctx.addInitScript(
    ({ chain }) => {
      const toB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
      const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
      const w = window as any
      const listeners: Record<string, Set<(e: unknown) => void>> = { change: new Set() }
      let accounts: any[] = []
      const makeAccount = async () => {
        const { address, bytes } = (await w.__qaWalletPubkey()) as { address: string; bytes: number[] }
        return {
          address,
          publicKey: new Uint8Array(bytes),
          chains: [chain],
          features: ["solana:signTransaction", "solana:signMessage", "solana:signAndSendTransaction"],
          label: "Naturre QA Wallet (test keys)",
        }
      }
      const wallet = {
        version: "1.0.0",
        name: "Naturre QA Wallet",
        icon:
          "data:image/svg+xml;base64," +
          btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1db954"/><text x="16" y="21" font-size="12" text-anchor="middle" fill="#fff" font-family="sans-serif">QA</text></svg>'),
        chains: [chain],
        get accounts() {
          return accounts
        },
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => {
              accounts = [await makeAccount()]
              listeners.change.forEach((l) => l({ accounts }))
              return { accounts }
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              accounts = []
              listeners.change.forEach((l) => l({ accounts }))
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (ev: string, l: (e: unknown) => void) => {
              ;(listeners[ev] ??= new Set()).add(l)
              return () => listeners[ev].delete(l)
            },
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: ["legacy", 0],
            signTransaction: async (...inputs: any[]) =>
              Promise.all(inputs.map(async (i) => ({ signedTransaction: fromB64(await w.__qaWalletSign("tx", toB64(i.transaction))) }))),
          },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async (...inputs: any[]) =>
              Promise.all(inputs.map(async (i) => ({ signedMessage: i.message, signature: fromB64(await w.__qaWalletSign("msg", toB64(i.message))) }))),
          },
          "solana:signAndSendTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: ["legacy", 0],
            signAndSendTransaction: async () => {
              throw new Error("QA wallet: signAndSendTransaction not supported; the app sends transactions itself")
            },
          },
        },
      }
      const register = ({ register }: { register: (w: unknown) => void }) => register(wallet)
      window.addEventListener("wallet-standard:app-ready", (e: any) => register(e.detail))
      window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }))
    },
    { chain },
  )

  return {
    async setSigner(k: Keypair) {
      signer = k
    },
    current: () => signer,
    signed,
  }
}
