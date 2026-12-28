import { api } from "@/convex/_generated/api"
import { HttpError, convex, route } from "@/lib/server/context"
import { liveCertificate } from "@/lib/server/mint"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Public certificate check: `?ref=` is a certificate ID or NFT address. Owner and status are read from chain on every call. */
export const GET = route(async (req, env) => {
  const ref = new URL(req.url).searchParams.get("ref")?.trim() ?? ""
  if (!ref || ref.length > 64) throw new HttpError(400, "Enter a certificate ID or NFT address")
  const c = convex(env)
  const certificate = await c.query(api.certificates.get, { ref })
  if (!certificate) throw new HttpError(404, "No Naturre certificate matches this ID or address")
  return { certificate, chain: await liveCertificate(env, c, certificate.asset) }
})
