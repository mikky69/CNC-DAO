"use client"

import { useGoogleSessionBridge } from "@/lib/useAuth"

/** Exchanges a verified Google sign-in for a Convex session (server-verified). */
export function GoogleSessionBridge() {
  useGoogleSessionBridge()
  return null
}
