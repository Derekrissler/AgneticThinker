import { parseDebate, parseSolution } from "../parse";
import { SOLVE_SYSTEM, SOLVE_USER, debatePrompt } from "../prompts";
import { fetchWithRetry, type RetryOptions } from "../retry";
import type { DebateReply, DebateRequest, ImageInput, Solution, SolveRequest, VisionProvider } from "../types";

const SOLUTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    problem: { type: "STRING" },
    reasoning: { type: "STRING" },
    final_answer: { type: "STRING" },
  },
  required: ["problem", "reasoning", "final_answer"],
};

const DEBATE_SCHEMA = {
  type: "OBJECT",
  properties: {
    decision: { type: "STRING", enum: ["defend", "concede"] },
    ...SOLUTION_SCHEMA.properties,
  },
  required: ["decision", ...SOLUTION_SCHEMA.required],
};

export class GeminiProvider implements VisionProvider {
  readonly name: string;
  constructor(
    private apiKey: string,
    private model = "gemini-2.5-flash",
    private retry: RetryOptions = {},
    private baseUrl = "https://generativelanguage.googleapis.com/v1beta",
  ) {
    this.name = `gemini:${model}`;
  }

  async solve({ image }: SolveRequest): Promise<Solution> {
    return parseSolution(await this.call([imagePart(image), { text: SOLVE_USER }], SOLUTION_SCHEMA));
  }

  async debate(req: DebateRequest): Promise<DebateReply> {
    const parts: unknown[] = [{ text: debatePrompt(req.problem, req.mine, req.theirs, req.round) }];
    if (req.image) parts.unshift(imagePart(req.image));
    return parseDebate(await this.call(parts, DEBATE_SCHEMA));
  }

  private async call(parts: unknown[], schema: unknown): Promise<string> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent`;
    const res = await fetchWithRetry(
      url,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SOLVE_SYSTEM }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
            responseSchema: schema,
            // Low media resolution = far fewer image tokens; plenty for printed/handwritten text.
            mediaResolution: "MEDIA_RESOLUTION_LOW",
            // Cap "thinking" tokens on 2.5 Flash to keep cost/latency down.
            thinkingConfig: { thinkingBudget: 1024 },
          },
        }),
      },
      this.retry,
    );
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("");
    if (!text) throw new Error(`Gemini returned no text: ${JSON.stringify(data).slice(0, 300)}`);
    return text;
  }
}

function imagePart(image: ImageInput) {
  return { inlineData: { mimeType: image.mimeType, data: image.base64 } };
}
