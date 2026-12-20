export interface RawLogEntry {
  model?: string;
  latency_ms?: number;
  latencyMs?: number;
  duration_ms?: number;
  status?: number;
  status_code?: number;
  error?: string | { message?: string; code?: string | number };
  input_tokens?: number;
  output_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  cached_tokens?: number;
  cache_read_input_tokens?: number;
  cost_usd?: number;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
  [key: string]: unknown;
}

export interface ModelStats {
  model: string;
  requests: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheHitPct: number;
  p50Ms: number;
  p95Ms: number;
  costUsd: number;
}

export interface LogReport {
  source: string;
  summary: {
    totalRequests: number;
    malformedLines: number;
    errors: number;
    errorRatePct: number;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    cacheHitPct: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    totalCostUsd: number;
  };
  models: ModelStats[];
  topErrors: Array<{ label: string; count: number }>;
}

// Per 1M tokens (USD) rough public list rates; falls back cleanly if unknown.
const MODEL_PRICING: Record<string, { in: number; out: number; cached: number }> = {
  "gpt-4o": { in: 2.5, out: 10.0, cached: 1.25 },
  "gpt-4o-mini": { in: 0.15, out: 0.6, cached: 0.075 },
  "gpt-4.1": { in: 2.0, out: 8.0, cached: 0.5 },
  "gpt-4.1-mini": { in: 0.4, out: 1.6, cached: 0.1 },
  "o3-mini": { in: 1.1, out: 4.4, cached: 0.55 },
  "claude-3-5-sonnet": { in: 3.0, out: 15.0, cached: 0.3 },
  "claude-3-7-sonnet": { in: 3.0, out: 15.0, cached: 0.3 },
  "claude-sonnet-4": { in: 3.0, out: 15.0, cached: 0.3 },
  "claude-3-5-haiku": { in: 0.8, out: 4.0, cached: 0.08 },
  "gemini-2.0-flash": { in: 0.1, out: 0.4, cached: 0.025 },
  "gemini-2.5-pro": { in: 1.25, out: 10.0, cached: 0.31 },
};

function lookupPricing(model: string): { in: number; out: number; cached: number } | undefined {
  const lower = model.toLowerCase();
  for (const [key, price] of Object.entries(MODEL_PRICING)) {
    if (lower === key || lower.startsWith(key)) return price;
  }
  return undefined;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round(sorted[idx], 2);
}

function round(n: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function createDemoJsonl(): string {
  const rows: RawLogEntry[] = [
    { model: "gpt-4o", latency_ms: 820, status: 200, usage: { prompt_tokens: 1800, completion_tokens: 420, prompt_tokens_details: { cached_tokens: 1200 } } },
    { model: "gpt-4o", latency_ms: 1120, status: 200, usage: { prompt_tokens: 2400, completion_tokens: 510, prompt_tokens_details: { cached_tokens: 1600 } } },
    { model: "gpt-4o", latency_ms: 3450, status: 429, error: { code: 429, message: "rate_limit_exceeded" }, usage: { prompt_tokens: 900, completion_tokens: 0 } },
    { model: "gpt-4o-mini", latency_ms: 310, status: 200, usage: { prompt_tokens: 950, completion_tokens: 180, prompt_tokens_details: { cached_tokens: 600 } } },
    { model: "gpt-4o-mini", latency_ms: 420, status: 200, usage: { prompt_tokens: 1100, completion_tokens: 220, prompt_tokens_details: { cached_tokens: 700 } } },
    { model: "claude-sonnet-4-20250514", latency_ms: 1450, status: 200, usage: { input_tokens: 3200, output_tokens: 680, cache_read_input_tokens: 2100 } },
    { model: "claude-sonnet-4-20250514", latency_ms: 1980, status: 200, usage: { input_tokens: 4100, output_tokens: 740, cache_read_input_tokens: 2800 } },
    { model: "claude-sonnet-4-20250514", latency_ms: 5200, status: 503, error: "overloaded_error", usage: { input_tokens: 1200, output_tokens: 0 } },
  ];
  return rows.map((r) => JSON.stringify(r)).join("\n");
}

export interface AnalyzeOptions {
  modelFilter?: string;
  onlyErrors?: boolean;
}

export function analyzeJsonl(
  content: string,
  source = "logs.jsonl",
  options: AnalyzeOptions = {}
): LogReport {
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  let malformedLines = 0;

  const allLatencies: number[] = [];
  let totalErrors = 0;
  let totalIn = 0;
  let totalOut = 0;
  let totalCached = 0;
  let totalCost = 0;

  const errorCounts = new Map<string, number>();
  const modelMap = new Map<
    string,
    {
      requests: number;
      errors: number;
      inTok: number;
      outTok: number;
      cachedTok: number;
      latencies: number[];
      costUsd: number;
    }
  >();

  for (const line of lines) {
    let entry: RawLogEntry;
    try {
      const parsed = JSON.parse(line);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        malformedLines++;
        continue;
      }
      entry = parsed as RawLogEntry;
    } catch {
      malformedLines++;
      continue;
    }

    const model = typeof entry.model === "string" && entry.model.trim() ? entry.model.trim() : "unknown";
    if (options.modelFilter && !model.toLowerCase().includes(options.modelFilter.toLowerCase())) {
      continue;
    }
    const status = typeof entry.status === "number" ? entry.status : typeof entry.status_code === "number" ? entry.status_code : 200;
    const isError = status >= 400 || entry.error !== undefined;
    if (options.onlyErrors && !isError) {
      continue;
    }
    const latency =
      typeof entry.latency_ms === "number"
        ? entry.latency_ms
        : typeof entry.latencyMs === "number"
          ? entry.latencyMs
          : typeof entry.duration_ms === "number"
            ? entry.duration_ms
            : undefined;

    const usage = entry.usage ?? {};
    const inTok = Number(entry.input_tokens ?? entry.prompt_tokens ?? usage.input_tokens ?? usage.prompt_tokens ?? 0) || 0;
    const outTok = Number(entry.output_tokens ?? entry.completion_tokens ?? usage.output_tokens ?? usage.completion_tokens ?? 0) || 0;
    const cachedTok =
      Number(
        entry.cached_tokens ??
          entry.cache_read_input_tokens ??
          usage.cache_read_input_tokens ??
          usage.prompt_tokens_details?.cached_tokens ??
          0
      ) || 0;

    let cost = 0;
    if (typeof entry.cost_usd === "number" && Number.isFinite(entry.cost_usd)) {
      cost = entry.cost_usd;
    } else {
      const price = lookupPricing(model);
      if (price) {
        const uncachedIn = Math.max(0, inTok - cachedTok);
        cost = (uncachedIn * price.in + cachedTok * price.cached + outTok * price.out) / 1_000_000;
      }
    }

    let bucket = modelMap.get(model);
    if (!bucket) {
      bucket = { requests: 0, errors: 0, inTok: 0, outTok: 0, cachedTok: 0, latencies: [], costUsd: 0 };
      modelMap.set(model, bucket);
    }

    bucket.requests++;
    bucket.inTok += inTok;
    bucket.outTok += outTok;
    bucket.cachedTok += cachedTok;
    bucket.costUsd += cost;
    totalIn += inTok;
    totalOut += outTok;
    totalCached += cachedTok;
    totalCost += cost;

    if (latency !== undefined && Number.isFinite(latency) && latency >= 0) {
      allLatencies.push(latency);
      bucket.latencies.push(latency);
    }

    if (isError) {
      totalErrors++;
      bucket.errors++;
      const errLabel =
        typeof entry.error === "string"
          ? `${status}: ${entry.error}`
          : entry.error && typeof entry.error === "object" && entry.error.message
            ? `${status}: ${entry.error.message}`
            : `HTTP ${status}`;
      errorCounts.set(errLabel, (errorCounts.get(errLabel) ?? 0) + 1);
    }
  }

  const totalRequests = [...modelMap.values()].reduce((acc, m) => acc + m.requests, 0);
  allLatencies.sort((a, b) => a - b);

  const models: ModelStats[] = [...modelMap.entries()]
    .map(([model, b]) => {
      b.latencies.sort((a, c) => a - c);
      return {
        model,
        requests: b.requests,
        errors: b.errors,
        inputTokens: b.inTok,
        outputTokens: b.outTok,
        cachedTokens: b.cachedTok,
        cacheHitPct: b.inTok > 0 ? round((b.cachedTok / b.inTok) * 100, 1) : 0,
        p50Ms: percentile(b.latencies, 50),
        p95Ms: percentile(b.latencies, 95),
        costUsd: round(b.costUsd, 5),
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests);

  const topErrors = [...errorCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    source,
    summary: {
      totalRequests,
      malformedLines,
      errors: totalErrors,
      errorRatePct: totalRequests > 0 ? round((totalErrors / totalRequests) * 100, 2) : 0,
      inputTokens: totalIn,
      outputTokens: totalOut,
      cachedTokens: totalCached,
      cacheHitPct: totalIn > 0 ? round((totalCached / totalIn) * 100, 1) : 0,
      p50Ms: percentile(allLatencies, 50),
      p95Ms: percentile(allLatencies, 95),
      p99Ms: percentile(allLatencies, 99),
      totalCostUsd: round(totalCost, 5),
    },
    models,
    topErrors,
  };
}

export function formatText(report: LogReport): string {
  const s = report.summary;
  const lines = [
    `llmlog: ${report.source}`,
    `Requests: ${s.totalRequests} | Errors: ${s.errors} (${s.errorRatePct}%) | Cache Hit: ${s.cacheHitPct}% | Est. Cost: $${s.totalCostUsd.toFixed(5)}`,
    `Latency: P50 ${s.p50Ms}ms | P95 ${s.p95Ms}ms | P99 ${s.p99Ms}ms | Tokens: ${s.inputTokens} in / ${s.outputTokens} out (${s.cachedTokens} cached)`,
  ];
  if (report.models.length > 0) {
    lines.push("", "By Model:");
    for (const m of report.models) {
      lines.push(
        `  - ${m.model}: req=${m.requests} err=${m.errors} p50=${m.p50Ms}ms p95=${m.p95Ms}ms cache=${m.cacheHitPct}% cost=$${m.costUsd.toFixed(5)}`
      );
    }
  }
  if (report.topErrors.length > 0) {
    lines.push("", "Top Errors:");
    for (const e of report.topErrors) {
      lines.push(`  - [${e.count}x] ${e.label}`);
    }
  }
  return lines.join("\n");
}

export function formatMarkdown(report: LogReport): string {
  const s = report.summary;
  const lines = [
    `## llmlog Report: \`${report.source}\``,
    "",
    `| Requests | Errors | Error Rate | Cache Hit | P50 | P95 | P99 | Est. Cost |`,
    `| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`,
    `| ${s.totalRequests} | ${s.errors} | ${s.errorRatePct}% | ${s.cacheHitPct}% | ${s.p50Ms}ms | ${s.p95Ms}ms | ${s.p99Ms}ms | $${s.totalCostUsd.toFixed(5)} |`,
    "",
    "| Model | Req | Err | P50 | P95 | Cache % | Est. Cost |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.models.map(
      (m) => `| \`${m.model}\` | ${m.requests} | ${m.errors} | ${m.p50Ms}ms | ${m.p95Ms}ms | ${m.cacheHitPct}% | $${m.costUsd.toFixed(5)} |`
    ),
  ];
  if (report.topErrors.length > 0) {
    lines.push("", "### Top Errors", ...report.topErrors.map((e) => `- **${e.count}x** \`${e.label}\``));
  }
  return lines.join("\n");
}

export function formatHtml(report: LogReport): string {
  const s = report.summary;
  const esc = (v: string) =>
    v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const modelRows = report.models
    .map(
      (m) =>
        `<tr><td><code>${esc(m.model)}</code></td><td>${m.requests}</td><td>${m.errors}</td><td>${m.p50Ms}ms</td><td>${m.p95Ms}ms</td><td>${m.cacheHitPct}%</td><td>$${m.costUsd.toFixed(5)}</td></tr>`
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>llmlog Report</title>
<style>
  body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,sans-serif; background:#0b1120; color:#e2e8f0; padding:32px; }
  .wrap { max-width:1040px; margin:0 auto; }
  h1 { margin:0 0 6px; font-size:24px; }
  .sub { color:#94a3b8; margin-bottom:24px; font-size:14px; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:12px; margin-bottom:24px; }
  .card { background:#111827; border:1px solid #1e293b; border-radius:10px; padding:14px 16px; }
  .card .k { font-size:12px; color:#94a3b8; text-transform:uppercase; }
  .card .v { font-size:22px; font-weight:700; margin-top:4px; }
  table { width:100%; border-collapse:collapse; background:#111827; border:1px solid #1e293b; border-radius:10px; overflow:hidden; font-size:13px; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid #1e293b; }
  th { background:#0f172a; color:#94a3b8; }
  code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; background:#1e293b; padding:2px 5px; border-radius:4px; font-size:12px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>llmlog API Observability Report</h1>
  <div class="sub"><code>${esc(report.source)}</code></div>
  <div class="cards">
    <div class="card"><div class="k">Requests</div><div class="v">${s.totalRequests}</div></div>
    <div class="card"><div class="k">Error Rate</div><div class="v" style="color:${s.errorRatePct > 0 ? "#ef4444" : "#22c55e"}">${s.errorRatePct}%</div></div>
    <div class="card"><div class="k">Cache Hit</div><div class="v" style="color:#38bdf8">${s.cacheHitPct}%</div></div>
    <div class="card"><div class="k">P50 / P95</div><div class="v">${s.p50Ms}/${s.p95Ms}ms</div></div>
    <div class="card"><div class="k">Est. Cost</div><div class="v" style="color:#fbbf24">$${s.totalCostUsd.toFixed(4)}</div></div>
  </div>
  <table>
    <thead><tr><th>Model</th><th>Req</th><th>Err</th><th>P50</th><th>P95</th><th>Cache %</th><th>Est. Cost</th></tr></thead>
    <tbody>${modelRows}</tbody>
  </table>
</div>
</body>
</html>`;
}
