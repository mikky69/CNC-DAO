"use client"

import { useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { useQuery } from "convex/react"
import { api } from "@/convex/_generated/api"
import {
  SESSION_EVENT,
  authFetch,
  clearSession,
  getMockUser,
  getSessionStatus,
  getSessionToken,
  setMockUser,
  setSession,
  toSessionUser,
  type MockUser,
  type SessionStatus,
} from "@/lib/mockAuth"

/** The current short-lived access token, from memory (re-renders on login/logout/refresh). */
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
    authFetch("/api/auth/convex-session")
      .then(async (r) => (r.ok ? await r.json() : null))
      .then((res) => {
        if (res?.accessToken) setSession(res)
      })
      .catch(() => {})
      .finally(() => {
        inFlight.current = false
      })
  }, [status, googleSession, token])
}

export function useSessionStatus(): SessionStatus {
  const [s, setS] = useState<SessionStatus>(() => getSessionStatus())
  useEffect(() => {
    const refresh = () => setS(getSessionStatus())
    refresh()
    window.addEventListener(SESSION_EVENT, refresh)
    return () => window.removeEventListener(SESSION_EVENT, refresh)
  }, [])
  return s
}

/** True while a session exists (or is still being restored from the cookie, to avoid redirect flicker). */
export function useIsAuthenticated() {
  const { status } = useSession()
  const token = useSessionToken()
  const session = useSessionStatus()
  if (status === "loading" || session === "loading") return true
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
