import type { DebateReply, Solution } from "./types";

/** Extract the first balanced JSON object from model text (handles ```json fences / stray prose). */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* fall through */
  }
  const start = trimmed.indexOf("{");
  if (start < 0) throw new Error(`No JSON object in model output: ${trimmed.slice(0, 200)}`);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(trimmed.slice(start, i + 1));
  }
  throw new Error(`Unterminated JSON object in model output: ${trimmed.slice(0, 200)}`);
}

function str(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(str).join(", ");
  return "";
}

export function parseSolution(text: string): Solution {
  const obj = extractJson(text) as Record<string, unknown>;
  const final_answer = str(obj.final_answer ?? obj.answer);
  if (!final_answer) throw new Error(`Model JSON missing final_answer: ${text.slice(0, 200)}`);
  return { problem: str(obj.problem), reasoning: str(obj.reasoning), final_answer };
}

export function parseDebate(text: string): DebateReply {
  const sol = parseSolution(text);
  const raw = extractJson(text) as Record<string, unknown>;
  const decision = str(raw.decision).toLowerCase() === "concede" ? "concede" : "defend";
  return { ...sol, decision };
}
