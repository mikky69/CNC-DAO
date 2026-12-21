"use client"

import { useEffect, useState } from "react"
import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import { useSessionToken } from "@/lib/useAuth"
import {
  getUserTrees,
  type RegisteredTree,
} from "@/lib/registeredTrees"

type TreeRow = {
  _id: string
  name: string
  species: string
  location: string
  lat: number
  lng: number
  imageUrl?: string
  status: RegisteredTree["status"]
  onChainPda?: string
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
    onChainPda: t.onChainPda,
    nftAssetAddress: t.nftAssetAddress,
    certificateId: t.certificateId,
    certificateStatus: t.certificateStatus,
  }
}

/**
 * All trees for the public registry/maps. Sources the Convex `trees` table
 * and returns the exact live database count.
 */
export function useAllTrees(): RegisteredTree[] {
  const dbTrees = useQuery(api.trees.listAll)
  const [localTrees, setLocalTrees] = useState<RegisteredTree[]>(() => getUserTrees())

  useEffect(() => {
    const refresh = () => setLocalTrees(getUserTrees())
    refresh()
    window.addEventListener("trees:change", refresh)
    return () => window.removeEventListener("trees:change", refresh)
  }, [])

  if (dbTrees !== undefined) {
    return dbTrees.map(toRegisteredTree)
  }
  return localTrees
}

/**
 * The signed-in user's own trees, resolved server-side from the session
 * (precise coordinates are only returned to the owner). The wallet argument
 * is kept for call-site compatibility and is not used for identity.
 */
export function useMyTrees(_walletAddress?: string | null): RegisteredTree[] {
  const sessionToken = useSessionToken()
  const mine = useQuery(api.trees.listMine, sessionToken ? { sessionToken } : "skip")
  const [localTrees, setLocalTrees] = useState<RegisteredTree[]>(() => getUserTrees())

  useEffect(() => {
    const refresh = () => setLocalTrees(getUserTrees())
    refresh()
    window.addEventListener("trees:change", refresh)
    return () => window.removeEventListener("trees:change", refresh)
  }, [])

  if (!sessionToken) return []
  if (mine !== undefined) return mine.map(toRegisteredTree)
  return localTrees
}
