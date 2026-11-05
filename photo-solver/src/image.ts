import type { ImagesBindingLike } from "./providers";
import type { ImageInput } from "./types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Longest side after optional server-side resize. ~1024px keeps text legible and tokens low. */
export const TARGET_MAX_SIDE = 1024;

export class BadRequest extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function sniffMime(bytes: Uint8Array): string | undefined {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(8, 12))) return "image/heic";
  return undefined;
}

export function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  try {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    throw new BadRequest("Invalid base64 image");
  }
}

/**
 * Accepts: raw image body (image/jpeg etc. — what iOS Shortcuts sends with Request Body = File),
 * multipart/form-data with a file field (any name), or JSON {"image": "<base64 or data URL>"}.
 */
export async function readImageBytes(req: Request): Promise<Uint8Array> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_UPLOAD_BYTES) throw new BadRequest("Image too large (max 10 MB). Add a Resize Image step.", 413);
  const ct = (req.headers.get("content-type") || "").toLowerCase();

  let bytes: Uint8Array;
  if (ct.startsWith("multipart/form-data")) {
    const form = await req.formData();
    let file: File | undefined;
    for (const [, v] of form.entries()) {
      if (typeof v !== "string") {
        file = v as unknown as File;
        break;
      }
    }
    if (!file) throw new BadRequest("No file field in form data");
    bytes = new Uint8Array(await file.arrayBuffer());
  } else if (ct.startsWith("application/json")) {
    const body = (await req.json().catch(() => ({}))) as { image?: unknown };
    if (typeof body.image !== "string") throw new BadRequest('JSON body must be {"image": "<base64>"}');
    bytes = fromBase64(body.image);
  } else {
    bytes = new Uint8Array(await req.arrayBuffer());
  }
  if (bytes.length === 0) throw new BadRequest("Empty body: POST a JPEG image");
  if (bytes.length > MAX_UPLOAD_BYTES) throw new BadRequest("Image too large (max 10 MB)", 413);
  return bytes;
}

/** Downscale with the Cloudflare Images binding when configured; otherwise pass through. */
export async function prepareImage(bytes: Uint8Array, images?: ImagesBindingLike): Promise<ImageInput> {
  let mime = sniffMime(bytes);
  if (images) {
    try {
      const stream = new Response(bytes).body as ReadableStream<Uint8Array>;
      const out = await images
        .input(stream)
        .transform({ width: TARGET_MAX_SIDE, height: TARGET_MAX_SIDE, fit: "scale-down" })
        .output({ format: "image/jpeg", quality: 80 });
      const resized = new Uint8Array(await out.response().arrayBuffer());
      if (resized.length > 0) {
        bytes = resized;
        mime = "image/jpeg";
      }
    } catch (err) {
      console.warn("Image resize failed, using original:", err);
    }
  }
  if (!mime) throw new BadRequest("Unrecognized image format; send JPEG or PNG", 415);
  if (mime === "image/heic") {
    throw new BadRequest("HEIC not supported: add a 'Convert Image' to JPEG step in the Shortcut", 415);
  }
  return { mimeType: mime, base64: toBase64(bytes) };
}
