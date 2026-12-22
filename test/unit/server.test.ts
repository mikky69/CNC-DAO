// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"
import { accountHash, loadAttestor, toHex } from "@/lib/server/identity"
import { ConfigError, resetServerEnv, serverEnv } from "@/lib/server/env"
import { DisabledIpfsProvider, KuboProvider, PinataProvider, canonicalJson } from "@/lib/server/ipfs"
import { DisabledImageProvider, OpenAIImageProvider, validateGeneratedImage } from "@/lib/server/imagegen"
import { ArtworkNotApprovedError, buildPrompt, categoryArt, loadTemplates, manifest, pickTraits } from "@/lib/server/artwork"
import { TemplateVariationProvider } from "@/lib/server/imagegen/template"
import { assertSameOrigin, readSessionCookie } from "@/lib/server/session"
import { sha256 as nobleSha } from "@noble/hashes/sha256"
import { LEGAL_NOTICE, buildCertificateMetadata, buildClanMetadata, buildTreePublicMetadata } from "@/lib/server/metadata"

const PEPPER = "p".repeat(40)

describe("identity", () => {
  it("account hash is deterministic, user-specific and pepper-dependent", () => {
    const a = toHex(accountHash(PEPPER, "user_1"))
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(toHex(accountHash(PEPPER, "user_1"))).toBe(a)
    expect(toHex(accountHash(PEPPER, "user_2"))).not.toBe(a)
    expect(toHex(accountHash("q".repeat(40), "user_1"))).not.toBe(a)
    expect(() => accountHash("short", "user_1")).toThrow(ConfigError)
  })

  it("loads the attestor from base58 or JSON and rejects bad keys", () => {
    const kp = Keypair.generate()
    expect(loadAttestor(bs58.encode(kp.secretKey)).publicKey.equals(kp.publicKey)).toBe(true)
    expect(loadAttestor(JSON.stringify(Array.from(kp.secretKey))).publicKey.equals(kp.publicKey)).toBe(true)
    expect(() => loadAttestor(null)).toThrow("not configured")
    expect(() => loadAttestor(bs58.encode(kp.publicKey.toBytes()))).toThrow("64-byte")
  })
})

describe("env validation", () => {
  const saved = { ...process.env }
  afterEach(() => {
    process.env = { ...saved }
    resetServerEnv()
  })
  const base = () => {
    process.env.NEXT_PUBLIC_CONVEX_URL = "https://example.convex.cloud"
    process.env.NATURRE_SERVER_SECRET = "s".repeat(40)
    process.env.ACCOUNT_HASH_PEPPER = PEPPER
  }

  it("defaults to localnet and disables unconfigured providers", () => {
    base()
    delete process.env.NEXT_PUBLIC_SOLANA_CLUSTER
    delete process.env.PINATA_JWT
    delete process.env.OPENAI_API_KEY
    const env = serverEnv()
    expect(env.cluster).toBe("localnet")
    expect(env.rpcUrl).toBe("http://127.0.0.1:8899")
    expect(env.ipfs.provider).toBe("disabled")
    expect(env.imageGen.provider).toBe("disabled")
    expect(env.clanArtReviewRequired).toBe(true)
  })

  it("fails closed on missing secrets and refuses mainnet without explicit opt-in", () => {
    base()
    delete process.env.NATURRE_SERVER_SECRET
    expect(() => serverEnv()).toThrow("NATURRE_SERVER_SECRET")
    resetServerEnv()
    base()
    process.env.NEXT_PUBLIC_SOLANA_CLUSTER = "mainnet-beta"
    expect(() => serverEnv()).toThrow("NATURRE_ALLOW_MAINNET")
  })
})

describe("providers", () => {
  it("disabled providers refuse instead of faking results", async () => {
    await expect(new DisabledIpfsProvider().uploadJson({}, "x")).rejects.toThrow("IPFS is not configured")
    await expect(new DisabledImageProvider().generate({ prompt: "x", references: [], size: "1024x1024" })).rejects.toThrow("not configured")
  })

  it("Pinata adapter pins with a bearer JWT and validates the returned CID", async () => {
    const cid = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku"
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ IpfsHash: cid }), { status: 200 }))
    const res = await new PinataProvider("jwt-token", "https://gw.example", fetchImpl as any).uploadJson({ b: 1, a: 2 }, "meta")
    expect(res.uri).toBe(`ipfs://${cid}`)
    const [url, init] = fetchImpl.mock.calls[0] as any
    expect(url).toContain("pinFileToIPFS")
    expect(init.headers.Authorization).toBe("Bearer jwt-token")
    const bad = vi.fn(async () => new Response(JSON.stringify({ IpfsHash: "not-a-cid" }), { status: 200 }))
    await expect(new PinataProvider("j", "g", bad as any).uploadJson({}, "m")).rejects.toThrow("invalid CID")
  })

  it("canonical JSON is key-order independent", () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe(canonicalJson({ a: { c: 2, d: 1 }, b: 1 }))
  })

  it("OpenAI adapter requires references and surfaces provider errors", async () => {
    const p = new OpenAIImageProvider("k", "gpt-image-1", vi.fn(async () => new Response("quota", { status: 429 })) as any)
    await expect(p.generate({ prompt: "x", references: [], size: "1024x1024" })).rejects.toThrow("reference")
    await expect(p.generate({ prompt: "x", references: [{ bytes: new Uint8Array([1]), fileName: "a.png", contentType: "image/png" }], size: "1024x1024" })).rejects.toThrow("429")
  })

  it("validates generated PNG output", () => {
    const png = new Uint8Array(64)
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    new DataView(png.buffer).setUint32(16, 1024)
    new DataView(png.buffer).setUint32(20, 1024)
    expect(validateGeneratedImage(png)).toEqual({ width: 1024, height: 1024 })
    expect(() => validateGeneratedImage(new Uint8Array(64))).toThrow("not a PNG")
  })
})

describe("artwork governance", () => {
  it("uses the owner-approved mapping: Terra = male artwork, Sylvia = female artwork", () => {
    const terra = categoryArt(1)
    const sylvia = categoryArt(2)
    expect([terra.name, terra.guardianTitle]).toEqual(["Terra", "Guardian of the Earth"])
    expect([sylvia.name, sylvia.guardianTitle]).toEqual(["Sylvia", "Guardian of the Forest"])
    expect(terra.templates.map((t) => t.file)).toEqual(["Pasted image.png"])
    expect(sylvia.templates.map((t) => t.file)).toEqual(["Pasted image (2).png"])
    expect(terra.approvedBy && sylvia.approvedBy).toBeTruthy()
    expect(() => categoryArt(99)).toThrow(ArtworkNotApprovedError)
  })

  it("refuses a category that is not approved", () => {
    const m = { ...manifest, categories: { "1": { ...manifest.categories["1"], assignmentStatus: "unassigned" as const } } }
    expect(() => categoryArt(1, m)).toThrow(ArtworkNotApprovedError)
  })

  it("loads the original template files and verifies their sha256", async () => {
    const [t] = await loadTemplates(categoryArt(1))
    expect(t.bytes.length).toBeGreaterThan(100_000)
    const tampered = { ...categoryArt(1), templates: [{ ...categoryArt(1).templates[0], sha256: "0".repeat(64) }] }
    await expect(loadTemplates(tampered)).rejects.toThrow(/sha256/)
  })

  it("does not treat Solara as a Clan Identity category", () => {
    expect(Object.values(manifest.categories).map((c) => c.name)).not.toContain("Solara")
  })

  it("builds deterministic traits and a prompt once a category is approved", () => {
    const approved = { ...manifest.categories["1"], assignmentStatus: "approved" as const, approvedBy: "owner", approvedAt: "2026-12-21", templates: [{ file: "x.png", sha256: "0".repeat(64), contentType: "image/png" }] }
    const m = { ...manifest, categories: { "1": approved } }
    const art = categoryArt(1, m)
    const traits = pickTraits(new Uint8Array([0, 1, 2]))
    expect(pickTraits(new Uint8Array([0, 1, 2]))).toEqual(traits)
    expect(buildPrompt(art, traits)).toContain("Terra")
  })
})

describe("metadata", () => {
  it("clan metadata is non-transferable with provenance", () => {
    const m = buildClanMetadata({
      categoryId: 1, categoryName: "Terra", symbol: "TERRA", guardianTitle: "Terra Guardian", imageCid: "bafyimg", imageSha256: "ab",
      traits: { pose: "standing watch" }, provenance: { jobId: "j", provider: "openai", model: "gpt-image-1", templateSha256: ["t"], generatedAt: "now" },
    })
    expect(m.attributes).toContainEqual({ trait_type: "Transferability", value: "Non-transferable" })
    expect(m.properties.naturre.provenance.provider).toBe("openai")
  })

  it("tree public metadata carries no precise GPS or personal data", () => {
    const m = buildTreePublicMetadata({
      treeIdHex: "aa", name: "Neem", species: "Neem", region: "Lagos", coarseLat: 6.5, coarseLng: 3.4, plantingDate: null,
      community: null, projectType: 1, evidenceHashHex: "bb", locationCommitmentHex: "cc",
    })
    const s = JSON.stringify(m)
    expect(s).not.toMatch(/email|phone|salt/i)
    expect(m.location.precision).toBe("0.1deg")
  })

  it("certificate metadata includes the certificate ID and the legal notice, no benefit claims", () => {
    const m = buildCertificateMetadata({
      certificateId: "NTR-CERT-000007", certificateNumber: 7, treeIdHex: "aa", treePda: "T", species: "Neem", region: "Lagos",
      plantingDate: "2026-01-01", verifiedAt: "2026-02-01", approvals: 2, treeMetadataCid: "bafytree", imageUri: null,
    })
    expect(m.name).toBe("Naturre Tree Certificate #000007")
    expect(m.attributes).toContainEqual({ trait_type: "Certificate ID", value: "NTR-CERT-000007" })
    expect(m.properties.naturre.legalNotice).toBe(LEGAL_NOTICE)
    expect(LEGAL_NOTICE).toMatch(/does not by itself confer carbon credits/)
  })
})

describe("template variation provider (no AI, no external service)", () => {
  it("produces a valid, deterministic PNG variation and reports only traits it renders", async () => {
    const art = categoryArt(1)
    const refs = await loadTemplates(art)
    const p = new TemplateVariationProvider()
    const seed = new Uint8Array(32).fill(7)
    const a = await p.generate({ prompt: "", references: refs, size: "1024x1024", traits: { palette: "dusk", pose: "x", emblem: "y" }, seed, clan: "Terra" } as any)
    const b = await p.generate({ prompt: "", references: refs, size: "1024x1024", traits: { palette: "dusk" }, seed, clan: "Terra" } as any)
    expect(validateGeneratedImage(a.bytes)).toEqual({ width: 1024, height: 1024 })
    expect(Buffer.from(nobleSha(a.bytes)).toString("hex")).toBe(Buffer.from(nobleSha(b.bytes)).toString("hex"))
    expect(Buffer.from(nobleSha(a.bytes)).toString("hex")).not.toBe(art.templates[0].sha256)
    expect(a.appliedTraits).toEqual({ palette: "dusk", vignette: expect.any(String), frame: "terra clan" })
    expect(a.appliedTraits).not.toHaveProperty("pose")
  }, 30_000)
})

describe("Kubo (self-hosted IPFS) provider", () => {
  it("adds with CIDv1 + pin and validates the returned CID", async () => {
    const cid = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku"
    const f = vi.fn(async () => new Response(JSON.stringify({ Hash: cid, Size: "5" })))
    const k = new KuboProvider("http://127.0.0.1:5001", f as any)
    const r = await k.uploadJson({ b: 1, a: 2 }, "m")
    expect(r).toMatchObject({ cid, uri: `ipfs://${cid}`, provider: "kubo" })
    expect((f.mock.calls[0] as unknown as [string])[0]).toContain("/api/v0/add?cid-version=1&pin=true")
  })
  it("rejects an invalid CID and surfaces node failures", async () => {
    const bad = new KuboProvider("http://x", (async () => new Response(JSON.stringify({ Hash: "not-a-cid" }))) as any)
    await expect(bad.uploadFile(new Uint8Array([1]), "f", "image/png")).rejects.toThrow(/invalid CID/)
    const down = new KuboProvider("http://x", (async () => new Response("", { status: 500 })) as any)
    await expect(down.uploadFile(new Uint8Array([1]), "f", "image/png")).rejects.toThrow(/upload failed/)
  })
})

describe("cookie session CSRF guard", () => {
  const env = { appDomain: "naturre.xyz" } as any
  const mk = (h: Record<string, string>) => new Request("http://localhost:3000/api/auth/token", { method: "POST", headers: h })
  it("accepts same-origin requests carrying the CSRF header", () => {
    expect(() => assertSameOrigin(mk({ origin: "http://localhost:3000", host: "localhost:3000", "x-naturre-csrf": "1" }), env)).not.toThrow()
    expect(() => assertSameOrigin(mk({ origin: "https://naturre.xyz", host: "localhost:3000", "x-naturre-csrf": "1" }), env)).not.toThrow()
  })
  it("refuses cross-site origins, missing Origin and missing CSRF header", () => {
    expect(() => assertSameOrigin(mk({ origin: "https://evil.example", host: "localhost:3000", "x-naturre-csrf": "1" }), env)).toThrow(/Cross-site/)
    expect(() => assertSameOrigin(mk({ host: "localhost:3000", "x-naturre-csrf": "1" }), env)).toThrow(/Origin/)
    expect(() => assertSameOrigin(mk({ origin: "http://localhost:3000", host: "localhost:3000" }), env)).toThrow(/CSRF/)
  })
  it("reads only a well-formed session cookie", () => {
    const tok = "a".repeat(64)
    expect(readSessionCookie(new Request("http://localhost/", { headers: { cookie: `x=1; naturre_session=${tok}` } }))).toBe(tok)
    expect(readSessionCookie(new Request("http://localhost/", { headers: { cookie: "naturre_session=evil" } }))).toBeNull()
    expect(readSessionCookie(new Request("https://naturre.xyz/", { headers: { cookie: `naturre_session=${tok}` } }))).toBeNull() // https uses __Host- name
  })
})
