# @farryq/llmlog

[![npm version](https://img.shields.io/npm/v/@farryq/llmlog.svg)](https://www.npmjs.com/package/@farryq/llmlog)
[![CI](https://github.com/farryq/llmlog/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/llmlog/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency local LLM API JSONL log analyzer — error rates, P50/P95/P99 latency, prompt-cache hit %, estimated USD spend, dark HTML dashboard & CI SLO gates.

## Quick Start

```bash
npx @farryq/llmlog --demo
npx @farryq/llmlog api.jsonl --model claude --only-errors
npx @farryq/llmlog api.jsonl --max-error-rate 2 --max-p95-ms 2500 --max-cost-usd 1.5
npx @farryq/llmlog api.jsonl --html --out llmlog.html
```

## GitHub Actions

```yaml
- uses: farryq/llmlog@v0.1.0
  with:
    file: logs/llm-api.jsonl
    max-error-rate: "2"
    max-p95-ms: "2500"
    html-file: llmlog.html
```

## Related Tools

- [`@farryq/llmbudget`](https://github.com/farryq/llmbudget) — LLM API spend estimator & monthly budget gate
- [`@farryq/evalschema`](https://github.com/farryq/evalschema) — JSONL eval dataset schema validator
- [`@farryq/jsonldiff`](https://github.com/farryq/jsonldiff) — Keyed JSONL diff CLI for evals & logs

## License

MIT © farryq
