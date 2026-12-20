import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeJsonl, createDemoJsonl, formatHtml, formatMarkdown, formatText } from "./analyzer.js";

const VERSION = "0.2.0";

function printHelp(): void {
  console.log(`llmlog v${VERSION} — Local LLM API JSONL log analyzer & SLO gate

Usage:
  llmlog <logs.jsonl> [options]
  llmlog --demo [options]

Options:
  --format <fmt>          Output format: text | json | markdown | html (default: text)
  --markdown              Shortcut for --format markdown
  --html                  Shortcut for --format html
  --out <file>            Write output to file
  --model <substr>        Filter entries matching model substring
  --only-errors           Include only failed requests (status >= 400 or error)
  --max-error-rate <pct>  Exit 1 if error rate % exceeds threshold
  --max-p95-ms <ms>       Exit 1 if P95 latency exceeds threshold
  --max-cost-usd <usd>    Exit 1 if estimated total cost exceeds threshold
  -h, --help              Show help
  -v, --version           Show version
`);
}

function main(): void {
  const args = process.argv.slice(2);
  let format: "text" | "json" | "markdown" | "html" = "text";
  let outFile: string | undefined;
  let demo = false;
  let modelFilter: string | undefined;
  let onlyErrors = false;
  let maxErrRate: number | undefined;
  let maxP95: number | undefined;
  let maxCostUsd: number | undefined;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      printHelp();
      return;
    }
    if (a === "-v" || a === "--version") {
      console.log(VERSION);
      return;
    }
    if (a === "--demo") {
      demo = true;
      continue;
    }
    if (a === "--markdown") {
      format = "markdown";
      continue;
    }
    if (a === "--html") {
      format = "html";
      continue;
    }
    if (a === "--only-errors") {
      onlyErrors = true;
      continue;
    }
    if (a === "--model") {
      modelFilter = args[++i];
      continue;
    }
    if (a === "--out") {
      outFile = args[++i];
      continue;
    }
    if (a === "--max-error-rate") {
      maxErrRate = Number(args[++i]);
      if (!Number.isFinite(maxErrRate)) {
        console.error("Error: --max-error-rate must be a number.");
        process.exit(2);
      }
      continue;
    }
    if (a === "--max-p95-ms") {
      maxP95 = Number(args[++i]);
      if (!Number.isFinite(maxP95)) {
        console.error("Error: --max-p95-ms must be a number.");
        process.exit(2);
      }
      continue;
    }
    if (a === "--max-cost-usd") {
      maxCostUsd = Number(args[++i]);
      if (!Number.isFinite(maxCostUsd)) {
        console.error("Error: --max-cost-usd must be a number.");
        process.exit(2);
      }
      continue;
    }
    if (a === "--format") {
      const next = args[++i];
      if (next !== "text" && next !== "json" && next !== "markdown" && next !== "html") {
        console.error(`Error: invalid --format "${next}". Use text, json, markdown, or html.`);
        process.exit(2);
      }
      format = next;
      continue;
    }
    if (a.startsWith("-")) {
      console.error(`Error: unknown option "${a}". Use --help for usage.`);
      process.exit(2);
    }
    positional.push(a);
  }

  let content = "";
  let source = "demo.jsonl";
  if (demo) {
    content = createDemoJsonl();
  } else {
    const fileArg = positional[0];
    if (!fileArg) {
      printHelp();
      process.exit(2);
    }
    source = fileArg;
    try {
      content = readFileSync(resolve(fileArg), "utf8");
    } catch (err) {
      console.error(`Error reading "${fileArg}": ${(err as Error).message}`);
      process.exit(2);
    }
  }

  const report = analyzeJsonl(content, source, { modelFilter, onlyErrors });
  let output = "";
  if (format === "json") output = JSON.stringify(report, null, 2);
  else if (format === "markdown") output = formatMarkdown(report);
  else if (format === "html") output = formatHtml(report);
  else output = formatText(report);

  if (outFile) writeFileSync(resolve(outFile), output + "\n", "utf8");
  else console.log(output);

  if (
    (maxErrRate !== undefined && report.summary.errorRatePct > maxErrRate) ||
    (maxP95 !== undefined && report.summary.p95Ms > maxP95) ||
    (maxCostUsd !== undefined && report.summary.totalCostUsd > maxCostUsd)
  ) {
    process.exit(1);
  }
}

main();
