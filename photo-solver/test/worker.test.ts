import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { tinyJpeg } from "./mocks";

const env = { GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", SECOND_PROVIDER: "openai", AUTH_TOKEN: "secret" };

/** Stub global fetch: route to mocked Gemini / OpenAI responses by URL. */
function mockProviders(gemini: string[], openai: string[]) {
  let gi = 0;
  let oi = 0;
  const f = vi.fn(async (url: string) => {
    if (url.includes("generativelanguage")) {
      const text = gemini[Math.min(gi++, gemini.length - 1)];
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
    }
    const content = openai[Math.min(oi++, openai.length - 1)];
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}

const sol = (a: string, decision?: string) =>
  JSON.stringify({ problem: "2+2", reasoning: `got ${a}`, final_answer: a, ...(decision ? { decision } : {}) });

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://w.example/solve", {
    method: "POST",
    body,
    headers: { authorization: "Bearer secret", "content-type": "image/jpeg", ...headers },
  });

afterEach(() => vi.unstubAllGlobals());

describe("worker fetch handler (mocked providers, no keys needed)", () => {
  it("agree first try: raw JPEG body", async () => {
    const f = mockProviders([sol("4")], [sol("4.0")]);
    const res = await worker.fetch(post(tinyJpeg), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      answer: "4",
      agreed: true,
      rounds: 0,
      model_a: "gemini:gemini-2.5-flash",
      model_b: "openai:gpt-4.1-mini",
    });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("disagree then converge (multipart upload)", async () => {
    mockProviders([sol("4"), sol("4", "defend")], [sol("5"), sol("4", "concede")]);
    const form = new FormData();
    form.append("photo", new Blob([tinyJpeg], { type: "image/jpeg" }), "p.jpg");
    const req = new Request("https://w.example/solve", { method: "POST", body: form, headers: { authorization: "Bearer secret" } });
    const body = (await (await worker.fetch(req, env)).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ answer: "4", agreed: true, rounds: 1 });
  });

  it("never converge -> agreed=false after 2 rounds", async () => {
    const f = mockProviders([sol("4")], [sol("5")]);
    const body = (await (await worker.fetch(post(tinyJpeg), env)).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ agreed: false, rounds: 2, answers: { a: "4", b: "5" } });
    expect(f).toHaveBeenCalledTimes(6); // 2 solves + 2 rounds x 2 models
  });

  it("accepts JSON base64 bodies", async () => {
    mockProviders([sol("7")], [sol("7")]);
    const b64 = btoa(String.fromCharCode(...tinyJpeg));
    const res = await worker.fetch(post(JSON.stringify({ image: b64 }), { "content-type": "application/json" }), env);
    expect(((await res.json()) as { agreed: boolean }).agreed).toBe(true);
  });

  it("rejects missing/wrong auth token", async () => {
    mockProviders([sol("4")], [sol("4")]);
    const res = await worker.fetch(post(tinyJpeg, { authorization: "Bearer nope" }), env);
    expect(res.status).toBe(401);
  });

  it("rejects non-images and HEIC with helpful errors", async () => {
    mockProviders([sol("4")], [sol("4")]);
    expect((await worker.fetch(post("hello"), env)).status).toBe(415);
    const heic = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);
    const res = await worker.fetch(post(heic), env);
    expect(res.status).toBe(415);
    expect(((await res.json()) as { error: string }).error).toMatch(/JPEG/);
  });

  it("returns 500 with a clear message when keys are missing", async () => {
    const res = await worker.fetch(post(tinyJpeg), { AUTH_TOKEN: "secret" });
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toMatch(/GEMINI_API_KEY/);
  });

  it("GET / is a health check", async () => {
    const res = await worker.fetch(new Request("https://w.example/"), env);
    expect(res.status).toBe(200);
  });
});
