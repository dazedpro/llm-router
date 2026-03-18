import { appendFile } from 'fs/promises';
import { join } from 'path';

const METRICS_FILE = process.env.METRICS_FILE || join(
  process.env.HOME || '/tmp',
  'src/llm-router/metrics.jsonl'
);

export async function recordRequest({ requestId, tier, model, classifyMs, totalMs, inputTokens, outputTokens, error }) {
  const entry = {
    ts: new Date().toISOString(),
    requestId,
    tier,
    model,
    classifyMs,
    totalMs,
    inputTokens,
    outputTokens,
    ...(error ? { error: String(error) } : {})
  };

  try {
    await appendFile(METRICS_FILE, JSON.stringify(entry) + '\n', 'utf8');
  } catch (err) {
    // Non-fatal
    console.warn(`[metrics] write failed: ${err.message}`);
  }
}

export function createTimer() {
  const start = Date.now();
  return () => Date.now() - start;
}
