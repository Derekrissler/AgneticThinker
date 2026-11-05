import { describe, expect, it } from "vitest";
import { answersMatch } from "../src/normalize";

describe("answersMatch", () => {
  const same: [string, string][] = [
    ["3/4", "0.75"],
    ["0.75", "75%"],
    ["1 1/2", "1.5"],
    ["-3/4", "-0.75"],
    ["1/3", "0.333"],
    ["2/3", "0.67"],
    ["$1,200", "1200"],
    ["12 cm", "12"],
    ["12cm", "12.0"],
    ["x = 5", "5"],
    ["x = 2 or x = -3", "-3, 2"],
    ["Answer: 42.", "42"],
    ["\\frac{1}{2}", "0.5"],
    ["\\boxed{7}", "7"],
    ["B", "(b)"],
    ["b) 42", "B"],
    ["1.5e3", "1500"],
    ["2*sqrt(3)", "2 sqrt(3)"],
    ["Paris", "paris"],
  ];
  it.each(same)("%s == %s", (a, b) => expect(answersMatch(a, b)).toBe(true));

  const different: [string, string][] = [
    ["3/4", "0.7"],
    ["0.33", "0.34"],
    ["12", "14"],
    ["2", "2, 3"],
    ["A", "B"],
    ["x = 2", "x = -2"],
    ["0.75", "0.8"],
    ["0.667", "0.66"],
    ["", ""],
  ];
  it.each(different)("%s != %s", (a, b) => expect(answersMatch(a, b)).toBe(false));
});
