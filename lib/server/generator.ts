import "./guard"
import { PNG } from "pngjs"
import { sha256 } from "@noble/hashes/sha256"

/**
 * Naturre artwork generator: no AI, no external service, no cost.
 *
 * Draws a deterministic variation of the owner-approved clan template from a
 * 32-byte seed: colour grade, vignette, a field of drifting spirit lights and
 * a clan frame. The character itself is never altered. Only what is actually
 * drawn is reported in `traits`, so metadata cannot claim something the image
 * does not show.
 */
export const GENERATOR = "naturre-template-v2"

type Rgb = [number, number, number]
const TIMES: [string, { grade: Rgb; lift: number; sat: number }][] = [
  ["Dawn", { grade: [1.08, 0.98, 0.92], lift: 6, sat: 1.05 }],
  ["Midday", { grade: [1.0, 1.02, 1.0], lift: 0, sat: 1.12 }],
  ["Dusk", { grade: [1.12, 0.9, 0.82], lift: -4, sat: 1.08 }],
  ["Moonlit", { grade: [0.82, 0.92, 1.12], lift: -10, sat: 0.8 }],
]
const VIGNETTES: [string, number][] = [["Soft", 0.25], ["Medium", 0.4], ["Deep", 0.55]]
const LIGHTS: [string, Rgb][] = [
  ["Gold", [255, 214, 110]],
  ["Emerald", [90, 255, 150]],
  ["Azure", [110, 200, 255]],
  ["Rose", [255, 150, 190]],
  ["White", [245, 250, 255]],
]
const FRAMES: Record<string, Rgb> = { Terra: [92, 64, 38], Sylva: [34, 92, 52] }
const GOLD: Rgb = [201, 162, 39]

/** Endless deterministic numbers in [0, 1) derived from the seed. */
function stream(seed: Uint8Array) {
  let block = sha256(seed)
  let i = 0
  return () => {
    if (i + 4 > block.length) {
      block = sha256(block)
      i = 0
    }
    const n = new DataView(block.buffer, block.byteOffset + i, 4).getUint32(0)
    i += 4
    return n / 2 ** 32
  }
}

export function generateArtwork(template: Uint8Array, clan: string, seed: Uint8Array): { bytes: Uint8Array; traits: Record<string, string> } {
  const frame = FRAMES[clan]
  if (!frame) throw new Error(`No frame colour for clan ${clan}`)
  const src = PNG.sync.read(Buffer.from(template))
  const { width: w, height: h } = src
  const next = stream(seed)
  const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)]

  const [time, tone] = pick(TIMES)
  const [vignette, strength] = pick(VIGNETTES)
  const [lightName, light] = pick(LIGHTS)
  const lightCount = 6 + Math.floor(next() * 19)

  // Spirit lights are accumulated in their own layer, kept clear of the centre so they never cover the face.
  const glow = new Float32Array(w * h)
  const size = Math.min(w, h)
  for (let n = 0; n < lightCount; n++) {
    let x = 0
    let y = 0
    do {
      x = next()
      y = next()
    } while (Math.abs(x - 0.5) < 0.2 && y > 0.08 && y < 0.8)
    const radius = size * (0.008 + next() * 0.022)
    const power = 0.45 + next() * 0.5
    const cx = x * w
    const cy = y * h
    for (let py = Math.max(0, Math.floor(cy - radius)); py < Math.min(h, cy + radius); py++) {
      for (let px = Math.max(0, Math.floor(cx - radius)); px < Math.min(w, cx + radius); px++) {
        const d = Math.hypot(px - cx, py - cy) / radius
        if (d < 1) glow[py * w + px] = Math.min(1, glow[py * w + px] + power * (1 - d) ** 2 * 1.6)
      }
    }
  }

  const out = new PNG({ width: w, height: h })
  const maxD = Math.hypot(w / 2, h / 2)
  const border = Math.round(size * 0.022)
  const inner = Math.max(2, Math.round(border * 0.25))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const i = p << 2
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y)
      const solid = edge < border - inner ? frame : edge < border ? GOLD : null
      const luma = 0.299 * src.data[i] + 0.587 * src.data[i + 1] + 0.114 * src.data[i + 2]
      const shade = 1 - strength * Math.pow(Math.hypot(x - w / 2, y - h / 2) / maxD, 2.2)
      for (let c = 0; c < 3; c++) {
        let v = solid?.[c]
        if (v === undefined) {
          v = ((luma + (src.data[i + c] - luma) * tone.sat) * tone.grade[c] + tone.lift) * shade
          v += (light[c] - v) * glow[p]
        }
        out.data[i + c] = Math.max(0, Math.min(255, v))
      }
      out.data[i + 3] = 255
    }
  }
  return {
    bytes: new Uint8Array(PNG.sync.write(out, { colorType: 2 })),
    traits: { "Time of Day": time, Vignette: vignette, "Spirit Lights": `${lightCount} ${lightName}`, Frame: clan },
  }
}
