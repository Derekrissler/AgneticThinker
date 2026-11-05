import type { DebateReply, DebateRequest, ImageInput, Solution, VisionProvider } from "../src/types";

/** Scripted provider: answers[0] is the initial solve, answers[n] the reply in debate round n. */
export class MockProvider implements VisionProvider {
  solveCalls = 0;
  debateCalls: DebateRequest[] = [];
  constructor(
    readonly name: string,
    private script: { answer: string; decision?: "defend" | "concede" }[],
  ) {}

  async solve(): Promise<Solution> {
    this.solveCalls++;
    const s = this.script[0]!;
    return { problem: "mock problem", reasoning: `${this.name} reasons ${s.answer}`, final_answer: s.answer };
  }

  async debate(req: DebateRequest): Promise<DebateReply> {
    this.debateCalls.push(req);
    const s = this.script[req.round] ?? this.script[this.script.length - 1]!;
    return {
      problem: req.problem,
      reasoning: `${this.name} round ${req.round}: ${s.answer}`,
      final_answer: s.answer,
      decision: s.decision ?? "defend",
    };
  }
}

export const tinyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
export const image: ImageInput = { mimeType: "image/jpeg", base64: "AAAA" };
