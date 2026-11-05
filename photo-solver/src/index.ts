import { BadRequest, prepareImage, readImageBytes } from "./image";
import { ConfigError, createProviders, type Env } from "./providers";
import { solveWithDebate } from "./solver";

export type { Env };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(req: Request, env: Env): boolean {
  if (!env.AUTH_TOKEN) return true;
  const header = req.headers.get("authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "") || req.headers.get("x-auth-token") || "";
  return timingSafeEqual(token, env.AUTH_TOKEN);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return json({ ok: true, usage: "POST a JPEG to /solve (Authorization: Bearer <AUTH_TOKEN>)" });
    }
    if (req.method !== "POST" || !["/", "/solve"].includes(url.pathname)) {
      return json({ error: "Not found" }, 404);
    }
    if (!authorized(req, env)) return json({ error: "Unauthorized" }, 401);

    try {
      const [modelA, modelB] = createProviders(env);
      const image = await prepareImage(await readImageBytes(req), env.IMAGES);
      const result = await solveWithDebate(image, modelA, modelB, {
        maxRounds: clampInt(env.MAX_DEBATE_ROUNDS, 2, 0, 2),
        debateIncludeImage: env.DEBATE_INCLUDE_IMAGE === "true",
      });
      return json(result);
    } catch (err) {
      if (err instanceof BadRequest) return json({ error: err.message }, err.status);
      if (err instanceof ConfigError) return json({ error: err.message }, 500);
      console.error(err);
      const msg = err instanceof Error ? err.message : String(err);
      return json({ error: "Solver failed", detail: msg.slice(0, 300) }, 502);
    }
  },
} satisfies ExportedHandler<Env>;

function clampInt(v: string | undefined, dflt: number, min: number, max: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}
