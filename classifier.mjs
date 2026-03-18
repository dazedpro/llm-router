import { CLASSIFIER } from './tiers.mjs';

const CLASSIFY_SYSTEM = `You are a request classifier for an LLM routing system. Analyze the user request and output EXACTLY one of: T1, T2, T3, T4. Nothing else. No explanation.

T1 - Simple/mechanical (local model, free):
- Heartbeat checks, status polls, ping/pong
- Yes/no questions, boolean checks
- Simple formatting, template filling
- Single-word or very short answers
- Trivial lookups

T2 - Routine/moderate (Claude Haiku):
- Summarization of text
- Data extraction from structured input
- Simple drafts, short emails
- Routine report generation
- Classification tasks with clear rules
- Translation

T3 - Complex/agentic (Claude Sonnet, DEFAULT):
- Code writing, debugging, review
- Research and analysis
- Multi-step reasoning
- Content creation, long-form writing
- Most agent work
- Anything unclear or ambiguous

T4 - Critical/expert (Claude Opus):
- Architecture decisions
- Strategic planning
- Complex multi-domain reasoning
- Critical code review for security/correctness
- Legal, financial, medical analysis
- Anything requiring top-tier accuracy

When in doubt, use T3.`;

export async function classify(messages, systemPrompt) {
  // Build a condensed version of the request for classification
  const preview = buildPreview(messages, systemPrompt);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLASSIFIER.timeoutMs);

  try {
    const res = await fetch(`${CLASSIFIER.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: CLASSIFIER.model,
        messages: [
          { role: 'system', content: CLASSIFY_SYSTEM },
          { role: 'user', content: preview }
        ],
        max_tokens: 5,
        temperature: 0,
        stream: false
      })
    });

    if (!res.ok) {
      throw new Error(`Classifier HTTP ${res.status}`);
    }

    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content?.trim() || '';
    const tier = raw.match(/^T[1-4]$/)?.[0];

    if (!tier) {
      console.warn(`[classifier] unexpected output: "${raw}", falling back to ${CLASSIFIER.fallbackTier}`);
      return CLASSIFIER.fallbackTier;
    }

    return tier;
  } catch (err) {
    if (err.name === 'AbortError') {
      console.warn(`[classifier] timeout after ${CLASSIFIER.timeoutMs}ms, falling back to ${CLASSIFIER.fallbackTier}`);
    } else {
      console.warn(`[classifier] error: ${err.message}, falling back to ${CLASSIFIER.fallbackTier}`);
    }
    return CLASSIFIER.fallbackTier;
  } finally {
    clearTimeout(timeout);
  }
}

function buildPreview(messages, systemPrompt) {
  const parts = [];
  if (systemPrompt) {
    parts.push(`[System]: ${systemPrompt.slice(0, 200)}`);
  }
  const lastFew = messages.slice(-3);
  for (const m of lastFew) {
    const content = typeof m.content === 'string'
      ? m.content
      : m.content?.map(c => c.text || '').join(' ') || '';
    parts.push(`[${m.role}]: ${content.slice(0, 300)}`);
  }
  return parts.join('\n').slice(0, 1000);
}
