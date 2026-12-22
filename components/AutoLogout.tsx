"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useSession, signOut } from "next-auth/react"
import { logoutSession } from "@/lib/mockAuth"

/**
 * Logs the user out whenever the app routes to the landing page (/).
 * Revokes the Convex session server-side, clears local state and ends any
 * Google (next-auth) session.
 */
export function AutoLogout() {
  const pathname = usePathname()
  const { data: googleSession, status } = useSession()

  useEffect(() => {
    if (pathname !== "/") return
    if (status === "loading") return
    // Revokes the cookie session server-side (no-op without one).
    void logoutSession()
    if (googleSession) signOut({ callbackUrl: "/" })
  }, [pathname, status, googleSession])

  return null
}
