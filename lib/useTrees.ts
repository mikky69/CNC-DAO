"use client"

import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { useSessionToken } from "@/lib/useAuth"
import type { RegisteredTree } from "@/lib/registeredTrees"

type TreeRow = {
  _id: string
  name: string
  species: string
  location: string
  lat: number
  lng: number
  imageUrl?: string
  status: RegisteredTree["status"]
  nftAssetAddress?: string
  certificateId?: string
  certificateStatus?: string
}

function toRegisteredTree(t: TreeRow): RegisteredTree {
  return {
    id: t._id,
    name: t.name,
    species: t.species,
    location: t.location,
    lat: t.lat,
    lng: t.lng,
    imageUrl: t.imageUrl,
    status: t.status,
    nftAssetAddress: t.nftAssetAddress,
    certificateId: t.certificateId,
    certificateStatus: t.certificateStatus,
  }
}

/** All public trees. Empty while loading. */
export function useAllTrees(): RegisteredTree[] {
  return (useQuery(api.trees.listAll) ?? []).map(toRegisteredTree)
}

/**
 * The signed-in user's own trees, resolved server-side from the session. The
 * wallet argument is kept for existing callers and is not used for identity.
 */
export function useMyTrees(_walletAddress?: string | null): RegisteredTree[] {
  const sessionToken = useSessionToken()
  return (useQuery(api.trees.listMine, sessionToken ? { sessionToken } : "skip") ?? []).map(toRegisteredTree)
}
