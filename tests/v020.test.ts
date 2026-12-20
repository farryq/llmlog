import { describe, expect, it } from "vitest";
import { analyzeJsonl, createDemoJsonl } from "../src/index.js";

describe("llmlog v0.2.0", () => {
  it("supports --model and --only-errors filtering", () => {
    const gptOnly = analyzeJsonl(createDemoJsonl(), "demo.jsonl", { modelFilter: "gpt-4o-mini" });
    expect(gptOnly.summary.totalRequests).toBe(2);
    expect(gptOnly.summary.errors).toBe(0);

    const errsOnly = analyzeJsonl(createDemoJsonl(), "demo.jsonl", { onlyErrors: true });
    expect(errsOnly.summary.totalRequests).toBe(2);
    expect(errsOnly.summary.errorRatePct).toBe(100);
  });
});
