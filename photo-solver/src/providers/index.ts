import type { RetryOptions } from "../retry";
import type { VisionProvider } from "../types";
import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai";

export interface Env {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GROQ_API_KEY?: string;
  AUTH_TOKEN?: string;
  SECOND_PROVIDER?: string;
  GEMINI_MODEL?: string;
  OPENAI_MODEL?: string;
  GROQ_MODEL?: string;
  OPENAI_IMAGE_DETAIL?: string;
  MAX_DEBATE_ROUNDS?: string;
  DEBATE_INCLUDE_IMAGE?: string;
  /** Optional Cloudflare Images binding for server-side resizing. */
  IMAGES?: ImagesBindingLike;
}

/** Minimal shape of the Cloudflare Images binding we use. */
export interface ImagesBindingLike {
  input(stream: ReadableStream<Uint8Array>): {
    transform(t: Record<string, unknown>): {
      output(o: { format: string; quality?: number }): Promise<{ response(): Response }>;
    };
  };
}

export class ConfigError extends Error {}

export function createProviders(env: Env, retry?: RetryOptions): [VisionProvider, VisionProvider] {
  if (!env.GEMINI_API_KEY) throw new ConfigError("GEMINI_API_KEY is not set");
  const a = new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL || undefined, retry);

  const which = (env.SECOND_PROVIDER || (env.OPENAI_API_KEY ? "openai" : "groq")).toLowerCase();
  let b: VisionProvider;
  if (which === "openai") {
    if (!env.OPENAI_API_KEY) throw new ConfigError("SECOND_PROVIDER=openai but OPENAI_API_KEY is not set");
    const detail = (env.OPENAI_IMAGE_DETAIL || "low") as "low" | "high" | "auto";
    b = OpenAICompatibleProvider.openai(env.OPENAI_API_KEY, env.OPENAI_MODEL || undefined, retry, detail);
  } else if (which === "groq") {
    if (!env.GROQ_API_KEY) throw new ConfigError("SECOND_PROVIDER=groq but GROQ_API_KEY is not set");
    b = OpenAICompatibleProvider.groq(env.GROQ_API_KEY, env.GROQ_MODEL || undefined, retry);
  } else {
    throw new ConfigError(`Unknown SECOND_PROVIDER "${which}" (use "openai" or "groq")`);
  }
  return [a, b];
}
