import { answersMatch } from "./normalize";
import type { DebateReply, ImageInput, Solution, SolveResult, VisionProvider } from "./types";

export interface SolverOptions {
  maxRounds?: number;
  /** Re-send the image in debate rounds (more tokens, better for diagrams). */
  debateIncludeImage?: boolean;
}

const clip = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Both models solve independently; if their normalized final answers differ, run up to
 * `maxRounds` debate rounds where each sees the other's reasoning and defends or concedes.
 */
export async function solveWithDebate(
  image: ImageInput,
  modelA: VisionProvider,
  modelB: VisionProvider,
  opts: SolverOptions = {},
): Promise<SolveResult> {
  const maxRounds = opts.maxRounds ?? 2;
  const base = { model_a: modelA.name, model_b: modelB.name };

  const [ra, rb] = await Promise.allSettled([modelA.solve({ image }), modelB.solve({ image })]);
  if (ra.status === "rejected" && rb.status === "rejected") {
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 140);
    throw new Error(`Both models failed. A: ${why(ra.reason)} | B: ${why(rb.reason)}`);
  }
  if (ra.status === "rejected" || rb.status === "rejected") {
    // Degrade gracefully: one answer is better than none, but it is not "agreed".
    const ok = (ra.status === "fulfilled" ? ra.value : (rb as PromiseFulfilledResult<Solution>).value);
    const failed = ra.status === "rejected" ? modelA.name : modelB.name;
    const err = ra.status === "rejected" ? ra.reason : (rb as PromiseRejectedResult).reason;
    return {
      ...base,
      answer: ok.final_answer,
      agreed: false,
      rounds: 0,
      reasoning_summary: clip(`${failed} failed (${String(err?.message ?? err).slice(0, 120)}). ${ok.reasoning}`),
      answers: { a: ra.status === "fulfilled" ? ra.value.final_answer : "", b: rb.status === "fulfilled" ? rb.value.final_answer : "" },
    };
  }

  let a: Solution | DebateReply = ra.value;
  let b: Solution | DebateReply = rb.value;
  const problem = a.problem || b.problem;

  if (answersMatch(a.final_answer, b.final_answer)) {
    return { ...base, answer: a.final_answer, agreed: true, rounds: 0, reasoning_summary: clip(a.reasoning), answers: { a: a.final_answer, b: b.final_answer } };
  }

  for (let round = 1; round <= maxRounds; round++) {
    const image_ = opts.debateIncludeImage ? image : undefined;
    const [na, nb]: [DebateReply, DebateReply] = await Promise.all([
      modelA.debate({ image: image_, problem, mine: a, theirs: b, round }),
      modelB.debate({ image: image_, problem, mine: b, theirs: a, round }),
    ]);
    a = na;
    b = nb;
    if (answersMatch(a.final_answer, b.final_answer)) {
      // Prefer the wording/reasoning of a model that held its ground.
      const aConceded = na.decision === "concede";
      const bConceded = nb.decision === "concede";
      const winner = aConceded && !bConceded ? b : a;
      const note =
        aConceded !== bConceded
          ? `${aConceded ? modelA.name : modelB.name} conceded in round ${round}. `
          : `Converged in round ${round}. `;
      return { ...base, answer: winner.final_answer, agreed: true, rounds: round, reasoning_summary: clip(note + winner.reasoning), answers: { a: a.final_answer, b: b.final_answer } };
    }
  }

  return {
    ...base,
    answer: `${a.final_answer} (A) vs ${b.final_answer} (B)`,
    agreed: false,
    rounds: maxRounds,
    reasoning_summary: clip(`No consensus. A: ${clip(a.reasoning, 190)} | B: ${clip(b.reasoning, 190)}`, 420),
    answers: { a: a.final_answer, b: b.final_answer },
  };
}
