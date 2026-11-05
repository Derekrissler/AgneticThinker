import { describe, expect, it } from "vitest";
import { solveWithDebate } from "../src/solver";
import type { VisionProvider } from "../src/types";
import { MockProvider, image } from "./mocks";

describe("solveWithDebate", () => {
  it("agrees on the first try (after normalization) with zero debate rounds", async () => {
    const a = new MockProvider("A", [{ answer: "3/4" }]);
    const b = new MockProvider("B", [{ answer: "0.75" }]);
    const r = await solveWithDebate(image, a, b);
    expect(r).toMatchObject({ answer: "3/4", agreed: true, rounds: 0, model_a: "A", model_b: "B" });
    expect(r.reasoning_summary).toContain("A reasons");
    expect(a.debateCalls).toHaveLength(0);
    expect(b.debateCalls).toHaveLength(0);
  });

  it("disagrees, then converges when one model concedes", async () => {
    const a = new MockProvider("A", [{ answer: "12" }, { answer: "12", decision: "defend" }]);
    const b = new MockProvider("B", [{ answer: "14" }, { answer: "x = 12", decision: "concede" }]);
    const r = await solveWithDebate(image, a, b);
    expect(r).toMatchObject({ answer: "12", agreed: true, rounds: 1 });
    expect(r.reasoning_summary).toMatch(/B conceded in round 1/);
    // Each model sees the other's reasoning, and no image is re-sent by default.
    expect(a.debateCalls[0]!.theirs.final_answer).toBe("14");
    expect(b.debateCalls[0]!.theirs.final_answer).toBe("12");
    expect(a.debateCalls[0]!.image).toBeUndefined();
  });

  it("converges in round 2 and uses the defender's answer", async () => {
    const a = new MockProvider("A", [{ answer: "5" }, { answer: "5" }, { answer: "7", decision: "concede" }]);
    const b = new MockProvider("B", [{ answer: "7" }, { answer: "7" }, { answer: "7 m", decision: "defend" }]);
    const r = await solveWithDebate(image, a, b);
    expect(r).toMatchObject({ answer: "7 m", agreed: true, rounds: 2 });
  });

  it("never converges -> agreed=false after max rounds, reports both answers", async () => {
    const a = new MockProvider("A", [{ answer: "2" }]);
    const b = new MockProvider("B", [{ answer: "3" }]);
    const r = await solveWithDebate(image, a, b, { maxRounds: 2 });
    expect(r.agreed).toBe(false);
    expect(r.rounds).toBe(2);
    expect(r.answers).toEqual({ a: "2", b: "3" });
    expect(r.answer).toBe("2 (A) vs 3 (B)");
    expect(r.reasoning_summary).toMatch(/No consensus/);
    expect(a.debateCalls).toHaveLength(2);
    expect(b.debateCalls).toHaveLength(2);
  });

  it("re-sends the image in debate rounds when configured", async () => {
    const a = new MockProvider("A", [{ answer: "1" }, { answer: "2" }]);
    const b = new MockProvider("B", [{ answer: "2" }]);
    await solveWithDebate(image, a, b, { debateIncludeImage: true });
    expect(a.debateCalls[0]!.image).toBe(image);
  });

  it("degrades to the surviving model when one provider fails", async () => {
    const a = new MockProvider("A", [{ answer: "42" }]);
    const b: VisionProvider = {
      name: "B",
      solve: async () => {
        throw new Error("boom");
      },
      debate: async () => {
        throw new Error("unused");
      },
    };
    const r = await solveWithDebate(image, a, b);
    expect(r).toMatchObject({ answer: "42", agreed: false, rounds: 0 });
    expect(r.reasoning_summary).toContain("B failed");
  });
});
