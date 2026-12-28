"use client"

import { useState } from "react"
import { useMutation } from "convex/react"
import { useWallet } from "@solana/wallet-adapter-react"
import bs58 from "bs58"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useSessionToken } from "@/lib/useAuth"

/**
 * Casts a Nature Hero vote. The hero signs a message with their linked wallet
 * (free, no transaction); Convex verifies it and applies the two-hero rule.
 */
export function useTreeReview() {
  const sessionToken = useSessionToken()
  const { publicKey, signMessage } = useWallet()
  const requestReview = useMutation(api.trees.requestReview)
  const submitReview = useMutation(api.trees.submitReview)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function review(tree: { _id: string }, approve: boolean) {
    setError(null)
    if (!sessionToken) return
    if (!publicKey || !signMessage) return setError("Connect your linked wallet to sign your review.")
    const notes = window.prompt(approve ? "Field verification notes:" : "Why are you rejecting this tree?")?.trim()
    if (notes === undefined) return
    if (!notes) return setError("Add your field verification notes.")
    const treeId = tree._id as Id<"trees">
    setBusyId(tree._id)
    try {
      const challenge = await requestReview({ sessionToken, treeId, approve, notes })
      if (challenge.wallet !== publicKey.toBase58()) throw new Error("The connected wallet is not the wallet linked to your account.")
      const signature = bs58.encode(await signMessage(new TextEncoder().encode(challenge.message)))
      await submitReview({ sessionToken, treeId, nonce: challenge.nonce, signature })
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? "Review failed")
    } finally {
      setBusyId(null)
    }
  }
  return { review, busyId, error, setError }
}
