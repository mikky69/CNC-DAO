export type RegisteredTree = {
  id: string
  name: string
  species: string
  location: string
  lat: number
  lng: number
  imageUrl?: string
  status: "verified" | "minted" | "pending" | "rejected"
  /** Set once the certificate mint is final on chain. */
  nftAssetAddress?: string
  certificateId?: string
  certificateStatus?: string
}

// Rough equirectangular projection — turns lat/lng into the x/y percentage
// positions TreeMap's flat abstract grid uses for pin placement.
export function latLngToXY(lat: number, lng: number) {
  return {
    x: ((lng + 180) / 360) * 100,
    y: ((90 - lat) / 180) * 100,
  }
}
