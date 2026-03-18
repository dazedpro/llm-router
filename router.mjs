import { spawn } from 'child_process';
import { TIERS } from './tiers.mjs';

export async function route(tier, request) {
  const config = TIERS[tier];

  if (!config) {
    throw new Error(`Unknown tier: ${tier}`);
  }

  if (config.type === 'ollama') {
    return routeOllama(config, request);
  } else if (config.type === 'claude-cli') {
    return routeClaudeCLI(config, request);
  }

  throw new Error(`Unknown backend type: ${config.type}`);
}

async function routeOllama(config, request) {
  // Convert Anthropic format → OpenAI format
  const messages = [];

  if (request.system) {
    messages.push({ role: 'system', content: request.system });
  }

  for (const m of request.messages) {
    const content = typeof m.content === 'string'
      ? m.content
      : m.content?.map(c => c.text || '').join('\n') || '';
    messages.push({ role: m.role, content });
  }

  const controller = new AbortController();
  const timeoutMs = parseInt(process.env.T1_TIMEOUT_MS || '30000');
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        messages,
        max_tokens: request.max_tokens || 4096,
        temperature: request.temperature ?? 0.7,
        stream: false
      })
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Ollama HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = data.choices?.[0]?.message?.content || '';

    // Convert OpenAI response → Anthropic format
    return {
      id: `msg_${Date.now()}`,
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text }],
      model: config.model,
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: data.usage?.prompt_tokens || 0,
        output_tokens: data.usage?.completion_tokens || 0
      }
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function routeClaudeCLI(config, request) {
  // Build the prompt text for claude -p
  const prompt = buildCliPrompt(request);

  const args = ['-p', '--model', config.model];

  if (request.max_tokens) {
    args.push('--max-tokens', String(request.max_tokens));
  }

  if (request.system) {
    args.push('--system', request.system);
  }

  return new Promise((resolve, reject) => {
    const proc = spawn('claude', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' }
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', chunk => { stdout += chunk; });
    proc.stderr.on('data', chunk => { stderr += chunk; });

    const timeoutMs = parseInt(process.env.CLAUDE_CLI_TIMEOUT_MS || '120000');
    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`Claude CLI timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    proc.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Claude CLI exited ${code}: ${stderr.slice(0, 500)}`));
        return;
      }

      resolve({
        id: `msg_${Date.now()}`,
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: stdout.trim() }],
        model: config.model,
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: {
          input_tokens: 0,
          output_tokens: 0
        }
      });
    });

    proc.on('error', err => {
      clearTimeout(timer);
      reject(err);
    });

    proc.stdin.write(prompt);
    proc.stdin.end();
  });
}

function buildCliPrompt(request) {
  // Extract the last user message as the main prompt
  // For multi-turn, build a conversation transcript
  const messages = request.messages || [];

  if (messages.length === 1) {
    const m = messages[0];
    return typeof m.content === 'string'
      ? m.content
      : m.content?.map(c => c.text || '').join('\n') || '';
  }

  // Multi-turn: format as Human/Assistant alternation
  return messages.map(m => {
    const role = m.role === 'user' ? 'Human' : 'Assistant';
    const content = typeof m.content === 'string'
      ? m.content
      : m.content?.map(c => c.text || '').join('\n') || '';
    return `${role}: ${content}`;
  }).join('\n\n') + '\n\nAssistant:';
}
