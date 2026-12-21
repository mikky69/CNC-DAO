"use client"

import { useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import {
  SESSION_EVENT,
  clearSession,
  getMockUser,
  getSessionToken,
  setMockUser,
  setSession,
  toSessionUser,
  type MockUser,
} from "@/lib/mockAuth"

/** The current Convex session token (re-renders on login/logout). */
export function useSessionToken(): string | null {
  const [token, setToken] = useState<string | null>(() => getSessionToken())
  useEffect(() => {
    const refresh = () => setToken(getSessionToken())
    refresh()
    window.addEventListener(SESSION_EVENT, refresh)
    window.addEventListener("storage", refresh)
    return () => {
      window.removeEventListener(SESSION_EVENT, refresh)
      window.removeEventListener("storage", refresh)
    }
  }, [])
  return token
}

/**
 * Exchanges a Google (next-auth) session for a Convex session once.
 * The email is verified server-side by /api/auth/convex-session.
 */
export function useGoogleSessionBridge() {
  const { data: googleSession, status } = useSession()
  const token = useSessionToken()
  const inFlight = useRef(false)
  useEffect(() => {
    if (status !== "authenticated" || !googleSession?.user?.email || token || inFlight.current) return
    inFlight.current = true
    fetch("/api/auth/convex-session", { method: "POST" })
      .then(async (r) => (r.ok ? ((await r.json()) as { sessionToken: string }) : null))
      .then((res) => {
        if (res?.sessionToken) setSession(res.sessionToken)
      })
      .catch(() => {})
      .finally(() => {
        inFlight.current = false
      })
  }, [status, googleSession, token])
}

/** True while a session token exists (or Google auth is still resolving, to avoid redirect flicker). */
export function useIsAuthenticated() {
  const { status } = useSession()
  const token = useSessionToken()
  if (status === "loading") return true
  if (status === "authenticated" && !token) return true // bridge in progress
  return Boolean(token)
}

/**
 * The current user, resolved server-side from the session token via
 * `users.me`. The local cache is shown only while the query is loading; an
 * invalid or expired session clears local state.
 */
export function useSessionUser(): MockUser | null {
  const token = useSessionToken()
  const me = useQuery(api.users.me, token ? { sessionToken: token } : "skip")
  const [cached, setCached] = useState<MockUser | null>(() => getMockUser())

  useEffect(() => {
    const refresh = () => setCached(getMockUser())
    window.addEventListener(SESSION_EVENT, refresh)
    return () => window.removeEventListener(SESSION_EVENT, refresh)
  }, [])

  useEffect(() => {
    if (!token) return
    if (me === null) clearSession()
    else if (me) {
      const fresh = toSessionUser(me)
      if (JSON.stringify(fresh) !== JSON.stringify(getMockUser())) setMockUser(fresh)
    }
  }, [me, token])

  if (!token) return null
  if (me) return toSessionUser(me)
  if (me === undefined) return cached
  return null
}
