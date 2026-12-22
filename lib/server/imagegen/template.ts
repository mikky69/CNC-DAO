import "../guard"
import { PNG } from "pngjs"
import type { GenerationRequest, GenerationResult, ImageProvider } from "./index"

/**
 * Template variation provider (no AI, no external service, no cost).
 *
 * Produces a new, deterministic variation of the owner-approved character
 * template by colour grading (time-of-day palette), vignette strength and a
 * clan frame. The character's identity, pose and composition are unchanged:
 * only traits it can actually render are reported back (`appliedTraits`), so
 * metadata never claims a pose or emblem that is not in the image.
 */

type Grade = { r: number; g: number; b: number; lift: number; sat: number }
const PALETTES: Record<string, Grade> = {
  dawn: { r: 1.08, g: 0.98, b: 0.92, lift: 6, sat: 1.05 },
  midday: { r: 1.0, g: 1.02, b: 1.0, lift: 0, sat: 1.12 },
  dusk: { r: 1.12, g: 0.9, b: 0.82, lift: -4, sat: 1.08 },
  moonlit: { r: 0.82, g: 0.92, b: 1.12, lift: -10, sat: 0.8 },
}
const FRAMES: Record<string, [number, number, number]> = {
  terra: [92, 64, 38], // earth brown
  sylvia: [34, 92, 52], // forest green
  sylva: [34, 92, 52],
  default: [40, 40, 40],
}
const VIGNETTES = ["soft", "medium", "deep"] as const
const VIG_STRENGTH = { soft: 0.25, medium: 0.4, deep: 0.55 }

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

export class TemplateVariationProvider implements ImageProvider {
  readonly name = "template"
  readonly model = "naturre-template-variation-v1"
  readonly enabled = true

  async generate(req: GenerationRequest & { traits?: Record<string, string>; seed?: Uint8Array; clan?: string }): Promise<GenerationResult> {
    const ref = req.references.find((r) => r.contentType === "image/png")
    if (!ref) throw new Error("Template variation needs an approved PNG template")
    const src = PNG.sync.read(Buffer.from(ref.bytes))
    const seed = req.seed ?? new Uint8Array(32)
    const paletteName = req.traits?.palette && PALETTES[req.traits.palette] ? req.traits.palette : Object.keys(PALETTES)[seed[0] % 4]
    const vignette = VIGNETTES[seed[1] % VIGNETTES.length]
    const clanKey = (req.clan ?? "default").toLowerCase()
    const frameRgb = FRAMES[clanKey] ?? FRAMES.default
    const g = PALETTES[paletteName]
    const vs = VIG_STRENGTH[vignette]

    const { width: w, height: h } = src
    const out = new PNG({ width: w, height: h })
    const cx = w / 2
    const cy = h / 2
    const maxD = Math.sqrt(cx * cx + cy * cy)
    const border = Math.round(Math.min(w, h) * 0.022)
    const inner = Math.max(2, Math.round(border * 0.25))

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (w * y + x) << 2
        let r = src.data[i]
        let gg = src.data[i + 1]
        let b = src.data[i + 2]
        // saturation around luma
        const l = 0.299 * r + 0.587 * gg + 0.114 * b
        r = l + (r - l) * g.sat
        gg = l + (gg - l) * g.sat
        b = l + (b - l) * g.sat
        // channel grade + lift
        r = r * g.r + g.lift
        gg = gg * g.g + g.lift
        b = b * g.b + g.lift
        // vignette
        const dx = x - cx
        const dy = y - cy
        const d = Math.sqrt(dx * dx + dy * dy) / maxD
        const v = 1 - vs * Math.pow(d, 2.2)
        r *= v
        gg *= v
        b *= v
        // frame: outer clan colour, thin gold inner line
        const edge = Math.min(x, y, w - 1 - x, h - 1 - y)
        if (edge < border - inner) {
          r = frameRgb[0]
          gg = frameRgb[1]
          b = frameRgb[2]
        } else if (edge < border) {
          r = 201
          gg = 162
          b = 39
        }
        out.data[i] = clamp(r)
        out.data[i + 1] = clamp(gg)
        out.data[i + 2] = clamp(b)
        out.data[i + 3] = 255
      }
    }
    const bytes = new Uint8Array(PNG.sync.write(out, { colorType: 2 }))
    return {
      bytes,
      contentType: "image/png",
      provider: this.name,
      model: this.model,
      appliedTraits: { palette: paletteName, vignette, frame: clanKey === "default" ? "plain" : `${clanKey} clan` },
    }
  }
}
