"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useSession, signOut } from "next-auth/react"
import { useMutation } from "convex/react"
import { api } from "@/convex/_generated/api"
import { clearSession, getSessionToken } from "@/lib/mockAuth"

/**
 * Logs the user out whenever the app routes to the landing page (/).
 * Revokes the Convex session server-side, clears local state and ends any
 * Google (next-auth) session.
 */
export function AutoLogout() {
  const pathname = usePathname()
  const { data: googleSession, status } = useSession()
  const logout = useMutation(api.users.logout)

  useEffect(() => {
    if (pathname !== "/") return
    if (status === "loading") return
    const token = getSessionToken()
    if (token) {
      logout({ sessionToken: token }).catch(() => {})
      clearSession()
    }
    if (googleSession) signOut({ callbackUrl: "/" })
  }, [pathname, status, googleSession, logout])

  return null
}
