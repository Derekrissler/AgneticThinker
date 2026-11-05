// Prompts are deliberately terse to keep token usage low.

export const SOLVE_SYSTEM =
  "You solve problems shown in photos (math, science, logic, multiple choice). " +
  "Reply with ONLY a JSON object: " +
  '{"problem":"<one-line restatement>","reasoning":"<key steps, max 80 words>","final_answer":"<answer only>"}. ' +
  "final_answer: just the result, no explanation. Prefer exact forms (e.g. 3/4, 2*sqrt(3)); " +
  "for multiple choice give the letter; for several values separate with commas.";

export const SOLVE_USER = "Solve the problem in this image.";

export function debatePrompt(
  problem: string,
  mine: { reasoning: string; final_answer: string },
  theirs: { reasoning: string; final_answer: string },
  round: number,
): string {
  return (
    `Debate round ${round}. Problem: ${problem}\n` +
    `Your answer: ${mine.final_answer}\nYour reasoning: ${mine.reasoning}\n` +
    `Another solver's answer: ${theirs.final_answer}\nTheir reasoning: ${theirs.reasoning}\n` +
    "Check both carefully. If they are right, concede and adopt their answer; if you are right, defend. " +
    "Reply with ONLY JSON: " +
    '{"decision":"defend"|"concede","problem":"<one line>","reasoning":"<max 80 words; point out the error>","final_answer":"<answer only>"}'
  );
}
