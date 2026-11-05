import { describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "../src/providers/gemini";
import { OpenAICompatibleProvider } from "../src/providers/openai";
import { createProviders, ConfigError } from "../src/providers";
import { parseSolution } from "../src/parse";
import { image } from "./mocks";

const geminiBody = (obj: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const openaiBody = (text: string) => ({ choices: [{ message: { content: text } }] });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const noSleep = async () => {};

describe("GeminiProvider", () => {
  it("sends image + JSON schema and parses final_answer", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok(geminiBody({ problem: "p", reasoning: "r", final_answer: "4" })));
    const p = new GeminiProvider("KEY", "gemini-2.5-flash", { fetchImpl, sleep: noSleep });
    const s = await p.solve({ image });
    expect(s.final_answer).toBe("4");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toContain("models/gemini-2.5-flash:generateContent");
    expect(init.headers["x-goog-api-key"]).toBe("KEY");
    const body = JSON.parse(init.body);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.contents[0].parts[0].inlineData).toEqual({ mimeType: "image/jpeg", data: "AAAA" });
  });

  it("retries on 429 then succeeds", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(ok(geminiBody({ problem: "p", reasoning: "r", final_answer: "9" })));
    const p = new GeminiProvider("KEY", undefined, { fetchImpl, sleep: noSleep });
    expect((await p.solve({ image })).final_answer).toBe("9");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("debate omits the image unless provided and parses decision", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      ok(geminiBody({ decision: "concede", problem: "p", reasoning: "r", final_answer: "5" })),
    );
    const p = new GeminiProvider("KEY", undefined, { fetchImpl, sleep: noSleep });
    const mine = { problem: "p", reasoning: "a", final_answer: "4" };
    const theirs = { problem: "p", reasoning: "b", final_answer: "5" };
    const d = await p.debate({ problem: "p", mine, theirs, round: 1 });
    expect(d).toMatchObject({ decision: "concede", final_answer: "5" });
    const body = JSON.parse(fetchImpl.mock.calls[0]![1].body);
    expect(body.contents[0].parts).toHaveLength(1);
    expect(body.contents[0].parts[0].text).toContain("Another solver's answer: 5");
  });
});

describe("OpenAICompatibleProvider", () => {
  it("OpenAI: uses json_object mode and low image detail", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok(openaiBody('{"problem":"p","reasoning":"r","final_answer":"1/2"}')));
    const p = OpenAICompatibleProvider.openai("SK", "gpt-4.1-mini", { fetchImpl, sleep: noSleep });
    expect((await p.solve({ image })).final_answer).toBe("1/2");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(init.headers.authorization).toBe("Bearer SK");
    const body = JSON.parse(init.body);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[1].content[0].image_url).toEqual({ url: "data:image/jpeg;base64,AAAA", detail: "low" });
  });

  it("Groq: hits the Groq endpoint without the detail field", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok(openaiBody('```json\n{"problem":"p","reasoning":"r","final_answer":"B"}\n```')));
    const p = OpenAICompatibleProvider.groq("GK", undefined, { fetchImpl, sleep: noSleep });
    expect(p.name).toMatch(/^groq:/);
    expect((await p.solve({ image })).final_answer).toBe("B");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(JSON.parse(init.body).messages[1].content[0].image_url).toEqual({ url: "data:image/jpeg;base64,AAAA" });
  });
});

describe("parseSolution", () => {
  it("extracts JSON from prose and coerces numbers", () => {
    expect(parseSolution('Sure! {"reasoning":"x {y}","final_answer":3} done').final_answer).toBe("3");
  });
  it("throws when final_answer is missing", () => {
    expect(() => parseSolution('{"reasoning":"r"}')).toThrow(/final_answer/);
  });
});

describe("createProviders", () => {
  it("picks openai or groq as model B", () => {
    expect(createProviders({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o" })[1].name).toMatch(/^openai:/);
    expect(createProviders({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" })[1].name).toMatch(/^groq:/);
    expect(createProviders({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q", SECOND_PROVIDER: "groq", GROQ_MODEL: "m" })[1].name).toBe("groq:m");
  });
  it("errors clearly on missing keys", () => {
    expect(() => createProviders({})).toThrow(ConfigError);
    expect(() => createProviders({ GEMINI_API_KEY: "g", SECOND_PROVIDER: "openai" })).toThrow(/OPENAI_API_KEY/);
  });
});
