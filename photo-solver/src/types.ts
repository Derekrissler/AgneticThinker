/** An image ready to send to a vision model. */
export interface ImageInput {
  mimeType: string;
  /** Base64-encoded bytes (no data: prefix). */
  base64: string;
}

/** What every model must return, parsed from a strict JSON object. */
export interface Solution {
  /** One-line restatement of the problem (lets debate rounds skip re-sending the image). */
  problem: string;
  /** Brief reasoning: key steps only. */
  reasoning: string;
  /** The final answer only, e.g. "3/4", "x = 2", "B". */
  final_answer: string;
}

export interface DebateReply extends Solution {
  /** "defend" = keep my answer, "concede" = adopt the other's answer. */
  decision: "defend" | "concede";
}

export interface SolveRequest {
  image: ImageInput;
}

export interface DebateRequest {
  /** Image is optional in debate rounds to save tokens. */
  image?: ImageInput;
  problem: string;
  mine: Solution;
  theirs: Solution;
  round: number;
}

/** Common interface for vision LLM providers. */
export interface VisionProvider {
  /** e.g. "gemini:gemini-2.5-flash" */
  readonly name: string;
  solve(req: SolveRequest): Promise<Solution>;
  debate(req: DebateRequest): Promise<DebateReply>;
}

export interface SolveResult {
  answer: string;
  agreed: boolean;
  /** Number of debate rounds run (0 = agreed on first try). */
  rounds: number;
  model_a: string;
  model_b: string;
  reasoning_summary: string;
  /** Each model's final answer, useful when agreed=false. */
  answers: { a: string; b: string };
}
