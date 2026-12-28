// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"
import { PNG } from "pngjs"
import { sha256 } from "@noble/hashes/sha256"
import { loadMintAuthority } from "@/lib/server/identity"
import { assetKeypair } from "@/lib/server/core"
import { ConfigError, resetServerEnv, serverEnv } from "@/lib/server/env"
import { DisabledIpfsProvider, KuboProvider, PinataProvider, canonicalJson } from "@/lib/server/ipfs"
import { ArtworkNotApprovedError, categoryArt, loadTemplates, manifest } from "@/lib/server/artwork"
import { generateArtwork } from "@/lib/server/generator"
import { parseSolPrice, usdToLamports } from "@/lib/server/price"
import { assertSameOrigin, readSessionCookie } from "@/lib/server/session"
import { LEGAL_NOTICE, buildCertificateMetadata, buildClanMetadata, buildTreePublicMetadata } from "@/lib/server/metadata"

const SEED = "p".repeat(40)

describe("identity", () => {
  it("one entitlement always maps to one address; anything else maps elsewhere", () => {
    const at = (seed: string, kind: any, key: string) => assetKeypair(seed, kind, key).publicKey.toBase58()
    const a = at(SEED, "clan", "user1:1")
    expect(at(SEED, "clan", "user1:1")).toBe(a)
    expect(new Set([a, at(SEED, "clan", "user1:2"), at(SEED, "clan", "user2:1"), at(SEED, "certificate", "user1:1"), at("q".repeat(40), "clan", "user1:1")]).size).toBe(5)
  })

  it("loads the mint authority from base58 or JSON and rejects bad keys", () => {
    const kp = Keypair.generate()
    expect(loadMintAuthority(bs58.encode(kp.secretKey)).publicKey.equals(kp.publicKey)).toBe(true)
    expect(loadMintAuthority(JSON.stringify(Array.from(kp.secretKey))).publicKey.equals(kp.publicKey)).toBe(true)
    expect(() => loadMintAuthority(null)).toThrow("not configured")
    expect(() => loadMintAuthority(bs58.encode(kp.publicKey.toBytes()))).toThrow("64-byte")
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
    process.env.ASSET_SEED_SECRET = SEED
  }

  it("defaults to localnet and disables unconfigured providers", () => {
    base()
    delete process.env.NEXT_PUBLIC_SOLANA_CLUSTER
    delete process.env.PINATA_JWT
    const env = serverEnv()
    expect(env.cluster).toBe("localnet")
    expect(env.rpcUrl).toBe("http://127.0.0.1:8899")
    expect(env.ipfs.provider).toBe("disabled")
    expect(env.treasury).toBeNull()
    expect(env.priceRpcUrl).toBe("https://api.mainnet-beta.solana.com")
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

  it("refuses an invalid treasury address", () => {
    base()
    process.env.MINT_FEE_TREASURY = "not-an-address"
    expect(() => serverEnv()).toThrow("MINT_FEE_TREASURY")
    process.env.MINT_FEE_TREASURY = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"
    expect(serverEnv().treasury).toBe(process.env.MINT_FEE_TREASURY)
  })
})

describe("SOL/USD price", () => {
  const OWNER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"
  const NOW = 1_800_000_000
  function account({ price = 58_90000000n, conf = 2_000000n, published = NOW, level = 1, feed = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d" } = {}) {
    const b = Buffer.alloc(134)
    Buffer.from("22f123639d7ef4cd", "hex").copy(b)
    b[40] = level
    Buffer.from(feed, "hex").copy(b, 41)
    b.writeBigInt64LE(price, 73)
    b.writeBigUInt64LE(conf, 81)
    b.writeInt32LE(-8, 89)
    b.writeBigInt64LE(BigInt(published), 93)
    return b
  }
  it("reads a valid price and rounds the $1 fee up", () => {
    const p = parseSolPrice(OWNER, account(), NOW + 30)
    expect(p.usd).toBeCloseTo(58.9)
    expect(usdToLamports(1, p)).toBe(16_977_929)
  })
  it("refuses stale, uncertain, unverified, zero, foreign and look-alike data", () => {
    expect(() => parseSolPrice(OWNER, account(), NOW + 121)).toThrow("old")
    expect(() => parseSolPrice(OWNER, account({ conf: 60_000000n }), NOW)).toThrow("uncertain")
    expect(() => parseSolPrice(OWNER, account({ price: 0n }), NOW)).toThrow("uncertain")
    expect(() => parseSolPrice(OWNER, account({ level: 0 }), NOW)).toThrow("verified")
    expect(() => parseSolPrice(OWNER, account({ feed: "00".repeat(32) }), NOW)).toThrow("SOL/USD")
    expect(() => parseSolPrice("11111111111111111111111111111111", account(), NOW)).toThrow("Pyth")
    expect(() => parseSolPrice(OWNER, Buffer.alloc(10), NOW)).toThrow("Pyth")
  })
})

describe("providers", () => {
  it("disabled providers refuse instead of faking results", async () => {
    await expect(new DisabledIpfsProvider().uploadJson({}, "x")).rejects.toThrow("IPFS is not configured")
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

})

describe("artwork governance", () => {
  it("uses the owner-approved mapping: Terra = male artwork, Sylva = female artwork", () => {
    const terra = categoryArt(1)
    const sylva = categoryArt(2)
    expect([terra.name, terra.guardianTitle]).toEqual(["Terra", "Guardian of the Earth"])
    expect([sylva.name, sylva.guardianTitle]).toEqual(["Sylva", "Guardian of the Forest"])
    expect(terra.templates.map((t) => t.file)).toEqual(["Pasted image.png"])
    expect(sylva.templates.map((t) => t.file)).toEqual(["Pasted image (2).png"])
    expect(terra.approvedBy && sylva.approvedBy).toBeTruthy()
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

})

describe("metadata", () => {
  it("clan metadata is non-transferable with provenance", () => {
    const m = buildClanMetadata({
      categoryId: 1, categoryName: "Terra", symbol: "TERRA", guardianTitle: "Terra Guardian", imageCid: "bafyimg", imageSha256: "ab",
      traits: { Vignette: "Soft" }, provenance: { generator: "g", seed: "s", templateSha256: ["t"] },
    })
    expect(m.attributes).toContainEqual({ trait_type: "Transferability", value: "Non-transferable" })
    expect(m.attributes).toContainEqual({ trait_type: "Vignette", value: "Soft" })
    expect(m.properties.naturre.provenance.generator).toBe("g")
  })

  it("tree public metadata carries no precise GPS or personal data", () => {
    const m = buildTreePublicMetadata({
      treeIdHex: "aa", name: "Neem", species: "Neem", region: "Lagos", coarseLat: 6.5, coarseLng: 3.4, plantingDate: "2026-01-01",
      community: null, imageUri: "ipfs://photo", evidenceHashHex: "bb", locationCommitmentHex: "cc",
    })
    const s = JSON.stringify(m)
    expect(s).not.toMatch(/email|phone|salt/i)
    expect(m.location.precision).toBe("0.1deg")
    expect(m.image).toBe("ipfs://photo")
  })

  it("certificate metadata includes the certificate ID and the legal notice, no benefit claims", () => {
    const m = buildCertificateMetadata({
      certificateId: "NTR-CERT-000007", certificateNumber: 7, treeIdHex: "aa", species: "Neem", region: "Lagos",
      plantingDate: "2026-01-01", verifiedAt: "2026-02-01", approvals: 2, treeMetadataCid: "bafytree", imageUri: null,
    })
    expect(m.name).toBe("Naturre Tree Certificate #000007")
    expect(m.attributes).toContainEqual({ trait_type: "Certificate ID", value: "NTR-CERT-000007" })
    expect(m.properties.naturre.legalNotice).toBe(LEGAL_NOTICE)
    expect(LEGAL_NOTICE).toMatch(/does not by itself confer carbon credits/)
  })
})

describe("artwork generator (no AI, no external service)", () => {
  it.each([[1, "Terra"], [2, "Sylva"]])("clan %i (%s): valid PNG at the template's size, repeatable per seed, keeps the character", async (id, name) => {
    const [template] = await loadTemplates(categoryArt(id))
    const make = (n: number) => generateArtwork(template.bytes, name, new Uint8Array(32).fill(n))
    const [a, again, b] = [make(7), make(7), make(8)]
    expect(Buffer.compare(a.bytes, again.bytes)).toBe(0)
    expect(Buffer.compare(a.bytes, b.bytes)).not.toBe(0)
    const [src, out] = [PNG.sync.read(Buffer.from(template.bytes)), PNG.sync.read(Buffer.from(a.bytes))] // read() checks every chunk's CRC
    expect([out.width, out.height]).toEqual([src.width, src.height])
    // Same picture underneath: the central area must still follow the template's light and dark.
    const light = (p: PNG) => {
      const v: number[] = []
      for (let y = p.height >> 2; y < (p.height * 3) >> 2; y += 8) for (let x = p.width >> 2; x < (p.width * 3) >> 2; x += 8) {
        const i = (y * p.width + x) * 4
        v.push(p.data[i] + p.data[i + 1] + p.data[i + 2])
      }
      const mean = v.reduce((m, n) => m + n, 0) / v.length
      return v.map((n) => n - mean)
    }
    const [p, q] = [light(src), light(out)]
    const dot = (m: number[], n: number[]) => m.reduce((sum, w, i) => sum + w * n[i], 0)
    expect(dot(p, q) / Math.sqrt(dot(p, p) * dot(q, q))).toBeGreaterThan(0.9)
    expect(Object.keys(a.traits)).toEqual(["Time of Day", "Vignette", "Spirit Lights", "Frame"])
  }, 30_000)

  it("does not run out: 4,444 seeds give 4,444 different pictures", () => {
    // A 64 px stand-in for the template keeps this fast; the drawing code is the same.
    const small = new PNG({ width: 64, height: 64 })
    small.data.fill(120)
    const bytes = new Uint8Array(PNG.sync.write(small))
    const seen = new Set<string>()
    for (let i = 0; i < 4444; i++) {
      const seed = new Uint8Array(32)
      new DataView(seed.buffer).setUint32(0, i)
      seen.add(Buffer.from(sha256(generateArtwork(bytes, "Sylva", seed).bytes)).toString("hex"))
    }
    expect(seen.size).toBe(4444)
  }, 60_000)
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
