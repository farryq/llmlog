import { describe, expect, it } from "vitest";
import { analyzeJsonl, createDemoJsonl, formatHtml, formatMarkdown, formatText } from "../src/index.js";

describe("llmlog", () => {
  it("computes error rate, cache hit %, latency percentiles, and estimated cost", () => {
    const report = analyzeJsonl(createDemoJsonl(), "demo.jsonl");
    expect(report.summary.totalRequests).toBe(8);
    expect(report.summary.errors).toBe(2);
    expect(report.summary.errorRatePct).toBe(25);
    expect(report.summary.cacheHitPct).toBeGreaterThan(50);
    expect(report.summary.p95Ms).toBeGreaterThan(3000);
    expect(report.summary.totalCostUsd).toBeGreaterThan(0);
    expect(report.models.length).toBe(3);
    expect(report.topErrors.length).toBe(2);

    expect(formatText(report)).toContain("llmlog: demo.jsonl");
    expect(formatMarkdown(report)).toContain("| Model | Req | Err | P50 | P95 | Cache % | Est. Cost |");
    expect(formatHtml(report)).toContain("llmlog API Observability Report");
  });

  it("skips malformed lines gracefully", () => {
    const content = `{"model":"gpt-4o-mini","latency_ms":100,"status":200,"input_tokens":100,"output_tokens":20}\nnot json`;
    const report = analyzeJsonl(content, "mixed.jsonl");
    expect(report.summary.totalRequests).toBe(1);
    expect(report.summary.malformedLines).toBe(1);
  });
});
