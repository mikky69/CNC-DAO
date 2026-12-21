import "./guard"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { sha256 } from "@noble/hashes/sha256"
import manifestJson from "../../assets/nft-templates/manifest.json"

/**
 * Artwork template manifest + prompt/trait construction for Clan Identity art.
 * Generation is refused for any category whose templates have not been
 * assigned AND approved by the owner. Template files are verified against
 * their recorded sha256 before use.
 */

export type TemplateRef = { file: string; sha256: string; contentType: string }
export type CategoryArt = {
  name: string
  guardianTitle: string
  templates: TemplateRef[]
  assignmentStatus: "unassigned" | "approved"
  approvedBy: string | null
  approvedAt: string | null
  styleNotes: string | null
}
export type Manifest = { version: number; sourceRoot: string; categories: Record<string, CategoryArt> }

export const manifest = manifestJson as unknown as Manifest

export class ArtworkNotApprovedError extends Error {}

export function categoryArt(categoryId: number, m: Manifest = manifest): CategoryArt {
  const c = m.categories[String(categoryId)]
  if (!c) throw new ArtworkNotApprovedError(`No artwork configuration for category ${categoryId}`)
  if (c.assignmentStatus !== "approved" || !c.approvedBy || !c.approvedAt || c.templates.length === 0) {
    throw new ArtworkNotApprovedError(
      `${c.name} artwork templates are not yet assigned and approved by the owner (assets/nft-templates/manifest.json)`,
    )
  }
  return c
}

export async function loadTemplates(c: CategoryArt, root = process.cwd(), m: Manifest = manifest) {
  return Promise.all(
    c.templates.map(async (t) => {
      const bytes = new Uint8Array(await readFile(path.join(root, m.sourceRoot, t.file)))
      const actual = Buffer.from(sha256(bytes)).toString("hex")
      if (actual !== t.sha256) throw new Error(`Template ${t.file} does not match its recorded sha256`)
      return { bytes, fileName: path.basename(t.file), contentType: t.contentType }
    }),
  )
}

/** Trait vocabulary. Deterministic from a seed so a job's traits are reproducible. */
export const TRAITS = {
  pose: ["standing watch", "arms open to the canopy", "kneeling to plant a seedling", "striding forward"],
  palette: ["dawn", "midday", "dusk", "moonlit"],
  emblem: ["seed", "leaf", "root", "river stone"],
} as const

export function pickTraits(seed: Uint8Array) {
  const out: Record<string, string> = {}
  let i = 0
  for (const [k, options] of Object.entries(TRAITS)) {
    out[k] = options[seed[i++ % seed.length] % options.length]
  }
  return out
}

export function buildPrompt(c: CategoryArt, traits: Record<string, string>) {
  return [
    `Create an original character portrait of a ${c.guardianTitle} from the Naturre ${c.name} clan,`,
    `faithful to the style, costume language and colour identity of the reference images.`,
    `Pose: ${traits.pose}. Lighting: ${traits.palette}. Emblem: ${traits.emblem}.`,
    c.styleNotes ? `Style notes: ${c.styleNotes}.` : "",
    "Single character, full body, square composition, no text, no watermark, no logos.",
  ]
    .filter(Boolean)
    .join(" ")
}
