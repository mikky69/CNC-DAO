"use client"

import { useEffect, useState } from "react"

/**
 * Public IPFS gateway used to DISPLAY content. NFT metadata always stores
 * `ipfs://<cid>`; the gateway is only a viewing choice (NEXT_PUBLIC_IPFS_GATEWAY,
 * default https://ipfs.io). Local QA can point this at the local node.
 */
export function ipfsUrl(uriOrCid: string | null | undefined): string | null {
  if (!uriOrCid) return null
  const gw = (process.env.NEXT_PUBLIC_IPFS_GATEWAY ?? "https://ipfs.io").replace(/\/$/, "")
  const cidPath = uriOrCid.replace(/^ipfs:\/\//, "")
  if (/^https?:\/\//.test(cidPath)) return cidPath
  return `${gw}/ipfs/${cidPath}`
}

export type NftMetadata = {
  name?: string
  symbol?: string
  description?: string
  image?: string
  attributes?: { trait_type: string; value: string | number }[]
}

/** Loads NFT metadata JSON from IPFS for display. Errors are surfaced, never replaced with placeholder data. */
export function useIpfsJson<T = NftMetadata>(uri: string | null | undefined) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: Boolean(uri) })
  useEffect(() => {
    const url = ipfsUrl(uri)
    if (!url) return setState({ data: null, error: null, loading: false })
    let cancelled = false
    setState((s) => ({ ...s, loading: true, error: null }))
    fetch(url)
      .then(async (r) => {
        if (!r.ok) throw new Error(`Metadata unavailable (${r.status})`)
        return (await r.json()) as T
      })
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((e) => !cancelled && setState({ data: null, error: e.message ?? "Metadata unavailable", loading: false }))
    return () => {
      cancelled = true
    }
  }, [uri])
  return state
}
