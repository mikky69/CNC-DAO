import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { MutationCtx, QueryCtx } from "./_generated/server"
import type { Id } from "./_generated/dataModel"
import { ed25519 } from "@noble/curves/ed25519"
import bs58 from "bs58"
import { audit, createSession, getViewer, randomHex, rateLimit, requireCapability, toPrivateUser } from "./lib/auth"

/**
 * Wallet sign-in and wallet linking by signed challenge.
 *
 * The wallet signs a human-readable message containing a single-use nonce
 * (Solana `signMessage`). The signature is verified here with ed25519 over the
 * exact stored message bytes. No private key ever leaves the wallet.
 */

export const CHALLENGE_TTL_MS = 5 * 60 * 1000

export function decodeWallet(wallet: string): Uint8Array {
  let bytes: Uint8Array
  try {
    bytes = bs58.decode(wallet)
  } catch {
    throw new ConvexError("Invalid wallet address")
  }
  if (bytes.length !== 32) throw new ConvexError("Invalid wallet address")
  return bytes
}

type ChallengePurpose = "login" | "link" | "review"
const ASK: Record<ChallengePurpose, string> = {
  login: "sign in with your Solana wallet",
  link: "link your Solana wallet",
  review: "sign your Nature Hero tree review",
}

export function buildChallengeMessage(p: {
  purpose: ChallengePurpose
  /** What is being signed, shown to the signer (used by reviews). */
  details?: string[]
  wallet: string
  nonce: string
  issuedAt: string
  expiresAt: string
  domain: string
}) {
  return [
    `${p.domain} wants you to ${ASK[p.purpose]}.`,
    "",
    "This request will not trigger a blockchain transaction or cost any fees.",
    "",
    `Purpose: ${p.purpose}`,
    ...(p.details ?? []),
    `Wallet: ${p.wallet}`,
    `Nonce: ${p.nonce}`,
    `Issued At: ${p.issuedAt}`,
    `Expires At: ${p.expiresAt}`,
  ].join("\n")
}

export function verifyWalletSignature(wallet: string, message: string, signatureB58: string): boolean {
  const pubkey = decodeWallet(wallet)
  let sig: Uint8Array
  try {
    sig = bs58.decode(signatureB58)
  } catch {
    return false
  }
  if (sig.length !== 64) return false
  try {
    return ed25519.verify(sig, new TextEncoder().encode(message), pubkey)
  } catch {
    return false
  }
}

function appDomain() {
  return process.env.NATURRE_APP_DOMAIN || "Naturre"
}

export async function issueChallenge(
  ctx: MutationCtx,
  purpose: ChallengePurpose,
  wallet: string,
  userId?: Id<"users">,
  review?: { treeId: Id<"trees">; approve: boolean; notes: string; details: string[] },
) {
  decodeWallet(wallet)
  await rateLimit(ctx, `wallet:challenge:${wallet}`, 10, 10 * 60 * 1000)
  const now = Date.now()
  const nonce = randomHex(16)
  const message = buildChallengeMessage({
    purpose,
    details: review?.details,
    wallet,
    nonce,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + CHALLENGE_TTL_MS).toISOString(),
    domain: appDomain(),
  })
  await ctx.db.insert("walletChallenges", {
    userId,
    purpose,
    wallet,
    nonce,
    message,
    review: review && { treeId: review.treeId, approve: review.approve, notes: review.notes },
    expiresAt: now + CHALLENGE_TTL_MS,
    createdAt: now,
  })
  return { nonce, message, expiresAt: now + CHALLENGE_TTL_MS }
}

/** Consumes a challenge exactly once. Throws on any mismatch. */
export async function consumeChallenge(
  ctx: MutationCtx,
  args: { purpose: ChallengePurpose; wallet: string; nonce: string; signature: string; userId?: Id<"users"> },
) {
  const challenge = await ctx.db
    .query("walletChallenges")
    .withIndex("by_nonce", (q) => q.eq("nonce", args.nonce))
    .first()
  if (!challenge || challenge.purpose !== args.purpose || challenge.wallet !== args.wallet) {
    throw new ConvexError("Invalid or unknown challenge")
  }
  if (challenge.usedAt) throw new ConvexError("Challenge already used")
  if (challenge.expiresAt <= Date.now()) throw new ConvexError("Challenge expired")
  if (args.purpose !== "login" && challenge.userId !== args.userId) throw new ConvexError("Challenge belongs to another session")
  if (!verifyWalletSignature(args.wallet, challenge.message, args.signature)) {
    throw new ConvexError("Signature verification failed")
  }
  await ctx.db.patch(challenge._id, { usedAt: Date.now() })
  return challenge
}

async function activeLinkForWallet(ctx: MutationCtx, wallet: string) {
  const links = await ctx.db
    .query("walletLinks")
    .withIndex("by_wallet", (q) => q.eq("wallet", wallet))
    .collect()
  return links.find((l) => l.status === "active") ?? null
}

export async function activeLinkForUser(ctx: QueryCtx, userId: Id<"users">) {
  const links = await ctx.db
    .query("walletLinks")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .collect()
  return links.find((l) => l.status === "active") ?? null
}

// ─── Sign in with wallet ────────────────────────────────

export const requestLoginChallenge = mutation({
  args: { wallet: v.string() },
  handler: async (ctx, args) => issueChallenge(ctx, "login", args.wallet),
})

export const verifyLogin = mutation({
  args: { wallet: v.string(), nonce: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    const challenge = await consumeChallenge(ctx, { purpose: "login", ...args })
    const link = await activeLinkForWallet(ctx, args.wallet)
    let userId: Id<"users">
    if (link) {
      userId = link.userId
    } else {
      // Legacy rows created by the old demo connectWallet carry walletAddress
      // without a verified link. Adopt only pure wallet accounts (no email or
      // password): an email account that merely *typed* this address must
      // not be taken over by whoever controls the wallet.
      const legacy = (
        await ctx.db
          .query("users")
          .withIndex("by_walletAddress", (q) => q.eq("walletAddress", args.wallet))
          .collect()
      ).find((u) => !u.email && !u.passwordHash)
      userId =
        legacy?._id ??
        (await ctx.db.insert("users", {
          walletAddress: args.wallet,
          role: "user",
          isActive: true,
          authProvider: "wallet",
          joinedAt: new Date().toISOString(),
        }))
      await ctx.db.insert("walletLinks", {
        userId,
        wallet: args.wallet,
        status: "active",
        verifiedAt: new Date().toISOString(),
        challengeNonce: challenge.nonce,
      })
      await ctx.db.patch(userId, { walletAddress: args.wallet })
    }
    const user = await ctx.db.get(userId)
    if (!user || user.isActive === false || user.deactivatedAt) throw new ConvexError("Account is deactivated")
    const session = await createSession(ctx, userId, "wallet")
    return { ...session, user: toPrivateUser(user) }
  },
})

// ─── Link a wallet to the signed-in account ─────────────

export const requestLinkChallenge = mutation({
  args: { sessionToken: v.string(), wallet: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "wallet:link")
    return issueChallenge(ctx, "link", args.wallet, user._id)
  },
})

export const verifyLink = mutation({
  args: { sessionToken: v.string(), wallet: v.string(), nonce: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "wallet:link")
    const challenge = await consumeChallenge(ctx, {
      purpose: "link",
      wallet: args.wallet,
      nonce: args.nonce,
      signature: args.signature,
      userId: user._id,
    })
    const existing = await activeLinkForWallet(ctx, args.wallet)
    if (existing && existing.userId !== user._id) {
      throw new ConvexError("This wallet is already linked to another Naturre account")
    }
    if (existing) return { wallet: args.wallet, alreadyLinked: true }

    const now = new Date().toISOString()
    const previous = await activeLinkForUser(ctx, user._id)
    if (previous) await ctx.db.patch(previous._id, { status: "unlinked", unlinkedAt: now })
    await ctx.db.insert("walletLinks", {
      userId: user._id,
      wallet: args.wallet,
      status: "active",
      verifiedAt: now,
      challengeNonce: challenge.nonce,
    })
    await ctx.db.patch(user._id, { walletAddress: args.wallet })
    await audit(ctx, {
      actorUserId: user._id,
      actor: args.wallet,
      action: previous ? "wallet.relink" : "wallet.link",
      targetType: "user",
      targetId: String(user._id),
      details: { previous: previous?.wallet ?? null },
    })
    return { wallet: args.wallet, alreadyLinked: false }
  },
})

export const unlink = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "wallet:link")
    const link = await activeLinkForUser(ctx, user._id)
    if (!link) return { success: true }
    await ctx.db.patch(link._id, { status: "unlinked", unlinkedAt: new Date().toISOString() })
    await ctx.db.patch(user._id, { walletAddress: undefined })
    await audit(ctx, {
      actorUserId: user._id,
      actor: link.wallet,
      action: "wallet.unlink",
      targetType: "user",
      targetId: String(user._id),
    })
    // NFTs stay in the wallet they were minted to; unlinking does not move or revoke them.
    return { success: true }
  },
})

export const myWallet = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    const active = await activeLinkForUser(ctx, viewer.user._id)
    return active ? { wallet: active.wallet, verifiedAt: active.verifiedAt } : null
  },
})
