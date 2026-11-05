import { parseDebate, parseSolution } from "../parse";
import { SOLVE_SYSTEM, SOLVE_USER, debatePrompt } from "../prompts";
import { fetchWithRetry, type RetryOptions } from "../retry";
import type { DebateReply, DebateRequest, ImageInput, Solution, SolveRequest, VisionProvider } from "../types";

/** Any OpenAI-compatible Chat Completions API with vision: OpenAI itself, or Groq. */
export class OpenAICompatibleProvider implements VisionProvider {
  readonly name: string;
  constructor(
    label: string,
    private apiKey: string,
    private model: string,
    private baseUrl: string,
    private retry: RetryOptions = {},
    /** OpenAI image detail; "low" = fixed ~85 image tokens. Omitted when undefined (e.g. Groq). */
    private detail?: "low" | "high" | "auto",
  ) {
    this.name = `${label}:${model}`;
  }

  static openai(apiKey: string, model = "gpt-4.1-mini", retry?: RetryOptions, detail: "low" | "high" | "auto" = "low") {
    return new OpenAICompatibleProvider("openai", apiKey, model, "https://api.openai.com/v1", retry, detail);
  }

  static groq(apiKey: string, model = "meta-llama/llama-4-scout-17b-16e-instruct", retry?: RetryOptions) {
    return new OpenAICompatibleProvider("groq", apiKey, model, "https://api.groq.com/openai/v1", retry);
  }

  async solve({ image }: SolveRequest): Promise<Solution> {
    return parseSolution(await this.call([this.imagePart(image), { type: "text", text: SOLVE_USER }]));
  }

  async debate(req: DebateRequest): Promise<DebateReply> {
    const content: unknown[] = [{ type: "text", text: debatePrompt(req.problem, req.mine, req.theirs, req.round) }];
    if (req.image) content.unshift(this.imagePart(req.image));
    return parseDebate(await this.call(content));
  }

  private async call(content: unknown[]): Promise<string> {
    const res = await fetchWithRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          // max_completion_tokens works on OpenAI (incl. reasoning models) and Groq; temperature is
          // left at default because some OpenAI models reject non-default values.
          max_completion_tokens: 1500,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SOLVE_SYSTEM },
            { role: "user", content },
          ],
        }),
      },
      this.retry,
    );
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error(`${this.name} returned no text: ${JSON.stringify(data).slice(0, 300)}`);
    return text;
  }

  private imagePart(image: ImageInput) {
    const url = `data:${image.mimeType};base64,${image.base64}`;
    return { type: "image_url", image_url: this.detail ? { url, detail: this.detail } : { url } };
  }
}
