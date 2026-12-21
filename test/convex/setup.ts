import { convexTest } from "convex-test"
import { ed25519 } from "@noble/curves/ed25519"
import bs58 from "bs58"
import schema from "../../convex/schema"
import { api } from "../../convex/_generated/api"

export const SERVER_SECRET = "s".repeat(48)
export const INDEXER_SECRET = "i".repeat(48)

export const modules = import.meta.glob("../../convex/**/*.*s")

export function makeT() {
  process.env.NATURRE_SERVER_SECRET = SERVER_SECRET
  process.env.INDEXER_SYNC_SECRET = INDEXER_SECRET
  return convexTest(schema, modules)
}
export type T = ReturnType<typeof makeT>

let n = 0
export async function signup(t: T, opts: { email?: string; role?: string } = {}) {
  const email = opts.email ?? `user${++n}-${Date.now()}@example.com`
  const res = await t.mutation(api.users.register, { email, password: "correct horse battery", name: "Test" })
  if (opts.role) {
    await t.run(async (ctx) => {
      await ctx.db.patch(res.user._id, { role: opts.role as any })
    })
  }
  return { ...res, email }
}

export function newWallet() {
  const secret = ed25519.utils.randomPrivateKey()
  const pub = ed25519.getPublicKey(secret)
  return {
    address: bs58.encode(pub),
    sign: (message: string) => bs58.encode(ed25519.sign(new TextEncoder().encode(message), secret)),
  }
}
