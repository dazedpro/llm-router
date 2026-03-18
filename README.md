# llm-router

An intelligent 4-tier LLM routing proxy that implements the Anthropic Messages API. Incoming requests are classified in ~30ms by a local Qwen3-0.6B model running on Ollama, then dispatched to the cheapest capable backend — from a free local model for heartbeats and yes/no questions, up to Claude Opus for architecture and expert reasoning. The result is dramatically lower cost and latency for the majority of requests, with no loss of quality on complex tasks.

## Architecture

```
Incoming Anthropic Messages API request
           │
           ▼
   server.mjs  (port 8319)
           │
           │  1. check MODEL_OVERRIDES (bypass classifier if explicit model)
           │  2. classify via Qwen3-0.6B (~30ms)
           ▼
   classifier.mjs ──► POST http://localhost:11434/v1/chat/completions
                       model: qwen3:0.6b
                       returns: "T1" | "T2" | "T3" | "T4"
           │
           ▼
   router.mjs
     ├── T1 ──► Ollama  (http://localhost:11434/v1, qwen3:4b)
     ├── T2 ──► claude -p --model claude-haiku-4-5-20251001
     ├── T3 ──► claude -p --model claude-sonnet-4-6
     └── T4 ──► claude -p --model claude-opus-4-6
```

## Tier Table

| Tier | Model | Type | Use Cases |
|------|-------|------|-----------|
| T1 | qwen3:4b (Ollama) | Local | Heartbeats, ping/pong, yes/no, boolean checks, trivial lookups, simple formatting |
| T2 | claude-haiku-4-5-20251001 | Claude CLI | Summarization, translation, data extraction, simple drafts, routine reports |
| T3 | claude-sonnet-4-6 | Claude CLI | Code writing/review/debugging, research, analysis, multi-step reasoning, most agent work |
| T4 | claude-opus-4-6 | Claude CLI | Architecture decisions, strategic planning, security analysis, complex multi-domain reasoning |

## Quick Start

### 1. Install and start Ollama

```bash
# macOS
brew install ollama
ollama serve
```

### 2. Pull required models

```bash
# Classifier (fast, ~500MB)
ollama pull qwen3:0.6b

# T1 backend (local inference, ~2.5GB)
ollama pull qwen3:4b
```

### 3. Ensure Claude CLI is available

The router uses `claude -p --model <model>` for T2/T3/T4. Make sure `claude` is on your PATH and authenticated:

```bash
which claude   # should return a path
claude --version
```

### 4. Start the router

```bash
cd ~/src/llm-router
node server.mjs
```

The server listens on port **8319** by default.

### 5. Test it

```bash
# Health check
curl http://localhost:8319/health

# Send a message (auto-classified)
curl -s http://localhost:8319/v1/messages \
  -H 'Content-Type: application/json' \
  -d '{
    "messages": [{"role": "user", "content": "ping"}]
  }' | jq .

# Force a specific tier via model name
curl -s http://localhost:8319/v1/messages \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "claude-opus-4-6",
    "messages": [{"role": "user", "content": "Design a distributed system"}]
  }' | jq .

# Metrics summary
curl http://localhost:8319/metrics/summary

# Run classification accuracy tests (requires Ollama + qwen3:0.6b)
node test/classify.test.mjs
```

## Configuration

All configuration is via environment variables. Defaults are shown.

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8319` | HTTP port to listen on |
| `LOG_LEVEL` | `info` | Log verbosity: `debug`, `info`, `warn`, `error` |
| `METRICS_FILE` | `~/src/llm-router/metrics.jsonl` | Append-only JSONL metrics log |
| `CLASSIFIER_URL` | `http://localhost:11434/v1` | Ollama base URL for the classifier |
| `CLASSIFIER_MODEL` | `qwen3:0.6b` | Model used for tier classification |
| `CLASSIFIER_TIMEOUT_MS` | `5000` | Max ms to wait for classification (falls back to T3) |
| `T1_URL` | `http://localhost:11434/v1` | Ollama base URL for T1 inference |
| `T1_MODEL` | `qwen3:4b` | Model for T1 (local Ollama) |
| `T1_TIMEOUT_MS` | `30000` | T1 request timeout |
| `T2_MODEL` | `claude-haiku-4-5-20251001` | Claude CLI model for T2 |
| `T3_MODEL` | `claude-sonnet-4-6` | Claude CLI model for T3 |
| `T4_MODEL` | `claude-opus-4-6` | Claude CLI model for T4 |
| `CLAUDE_CLI_TIMEOUT_MS` | `120000` | Timeout for claude CLI requests (T2/T3/T4) |

### Example: custom Ollama endpoint

```bash
T1_URL=http://gpu-box:11434/v1 \
CLASSIFIER_URL=http://gpu-box:11434/v1 \
node server.mjs
```

## Model Override (Bypass Classifier)

If a request includes a `model` field that matches a known model name, the classifier is skipped entirely and the request is routed directly to the appropriate tier:

| Model | Tier |
|-------|------|
| `claude-opus-4-6` | T4 |
| `claude-opus-4-5` | T4 |
| `claude-sonnet-4-6` | T3 |
| `claude-sonnet-4-5` | T3 |
| `claude-haiku-4-5-20251001` | T2 |
| `claude-haiku-4-5` | T2 |
| `qwen3:4b` | T1 |
| `qwen3:0.6b` | T1 |
| `local` | T1 |

## Integration with Claude Code / OpenClaw

Point any Anthropic-compatible client at `http://localhost:8319` as the base URL. For Claude Code, set:

```bash
export ANTHROPIC_BASE_URL=http://localhost:8319
```

Or in `~/.claude/settings.json` / your project's config, configure the API base URL to `http://localhost:8319`. All requests will be transparently classified and routed — responses are standard Anthropic Messages API format, so existing tooling works without modification.

The response includes diagnostic headers:

| Header | Description |
|--------|-------------|
| `X-Tier` | Which tier handled the request (T1–T4) |
| `X-Classify-Ms` | Time spent classifying (0 if model override) |
| `X-Total-Ms` | Total end-to-end latency |

## Metrics

Each request appends one JSON line to `metrics.jsonl`:

```json
{"ts":"2026-03-18T12:00:00.000Z","requestId":"req_1_1742299200000","tier":"T3","model":"claude-sonnet-4-6","classifyMs":28,"totalMs":4200,"inputTokens":150,"outputTokens":320}
```

Analyze with standard UNIX tools:

```bash
# Count requests per tier
jq -r '.tier' ~/src/llm-router/metrics.jsonl | sort | uniq -c

# Average classify time
jq '.classifyMs' ~/src/llm-router/metrics.jsonl | awk '{s+=$1;n++} END{print s/n "ms avg"}'

# Errors only
jq 'select(.error)' ~/src/llm-router/metrics.jsonl
```

## License

MIT
