import "../guard"
import type { ServerEnv } from "../env"
import { TemplateVariationProvider } from "./template"

export type GenerationRequest = {
  prompt: string
  /** Approved template images used as style/character references. */
  references: { bytes: Uint8Array; fileName: string; contentType: string }[]
  size: "1024x1024"
}

export type GenerationResult = {
  bytes: Uint8Array
  contentType: "image/png"
  provider: string
  model: string
  /** Traits actually realised in the image, when a provider cannot realise every requested trait. */
  appliedTraits?: Record<string, string>
}

export interface ImageProvider {
  readonly name: string
  readonly model: string
  readonly enabled: boolean
  generate(req: GenerationRequest & { traits?: Record<string, string>; seed?: Uint8Array }): Promise<GenerationResult>
}

export class ImageGenDisabledError extends Error {
  constructor() {
    super("Artwork generation is not configured (set IMAGE_PROVIDER=template, or IMAGE_PROVIDER=openai with OPENAI_API_KEY).")
  }
}

export class DisabledImageProvider implements ImageProvider {
  readonly name = "disabled"
  readonly model = "none"
  readonly enabled = false
  async generate(): Promise<GenerationResult> {
    throw new ImageGenDisabledError()
  }
}

/** OpenAI Images "edits" endpoint: generates a new image conditioned on the approved templates. */
export class OpenAIImageProvider implements ImageProvider {
  readonly name = "openai"
  readonly enabled = true
  constructor(private apiKey: string, readonly model: string, private fetchImpl: typeof fetch = fetch) {}

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    if (!req.references.length) throw new Error("At least one approved template reference is required")
    const form = new FormData()
    form.append("model", this.model)
    form.append("prompt", req.prompt)
    form.append("size", req.size)
    form.append("n", "1")
    for (const r of req.references) form.append("image[]", new Blob([r.bytes as unknown as ArrayBuffer], { type: r.contentType }), r.fileName)
    const res = await this.fetchImpl("https://api.openai.com/v1/images/edits", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      throw new Error(`Image provider error (${res.status}): ${text.slice(0, 300)}`)
    }
    const body = (await res.json()) as { data?: { b64_json?: string }[] }
    const b64 = body.data?.[0]?.b64_json
    if (!b64) throw new Error("Image provider returned no image")
    return { bytes: Uint8Array.from(Buffer.from(b64, "base64")), contentType: "image/png", provider: this.name, model: this.model }
  }
}

export function imageProvider(env: ServerEnv): ImageProvider {
  if (env.imageGen.provider === "openai") return new OpenAIImageProvider(env.imageGen.apiKey, env.imageGen.model)
  if (env.imageGen.provider === "template") return new TemplateVariationProvider()
  return new DisabledImageProvider()
}

/** Basic output validation before anything is pinned. */
export function validateGeneratedImage(bytes: Uint8Array): { width: number; height: number } {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 33 || !PNG.every((b, i) => bytes[i] === b)) throw new Error("Generated image is not a PNG")
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width < 512 || height < 512) throw new Error("Generated image is too small")
  if (bytes.length > 8 * 1024 * 1024) throw new Error("Generated image is too large")
  return { width, height }
}
