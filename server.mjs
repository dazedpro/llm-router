import { createServer } from 'http';
import { classify } from './classifier.mjs';
import { route } from './router.mjs';
import { recordRequest, createTimer } from './metrics.mjs';
import { logger } from './logger.mjs';
import { MODEL_OVERRIDES, TIERS } from './tiers.mjs';

const PORT = parseInt(process.env.PORT || '8318');
let requestCounter = 0;
const tierCounts = { T1: 0, T2: 0, T3: 0, T4: 0 };

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, anthropic-version'
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // Health check
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS_HEADERS });
    res.end(JSON.stringify({ status: 'ok', port: PORT, tierCounts }));
    return;
  }

  // Metrics summary
  if (req.method === 'GET' && url.pathname === '/metrics/summary') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS_HEADERS });
    res.end(JSON.stringify({ requests: requestCounter, tierCounts }));
    return;
  }

  // Models list (OpenAI-compatible)
  if (req.method === 'GET' && url.pathname === '/v1/models') {
    const models = Object.entries(MODEL_OVERRIDES).map(([id]) => ({
      id,
      object: 'model',
      created: 1700000000,
      owned_by: 'llm-router'
    }));
    // Also advertise the local Ollama models
    models.push(
      { id: 'qwen3:4b', object: 'model', created: 1700000000, owned_by: 'ollama' },
      { id: 'qwen3:0.6b', object: 'model', created: 1700000000, owned_by: 'ollama' }
    );
    res.writeHead(200, { 'Content-Type': 'application/json', ...CORS_HEADERS });
    res.end(JSON.stringify({ object: 'list', data: models }));
    return;
  }

  // Only handle POST /v1/messages
  if (req.method !== 'POST' || url.pathname !== '/v1/messages') {
    res.writeHead(404, { 'Content-Type': 'application/json', ...CORS_HEADERS });
    res.end(JSON.stringify({ error: { type: 'not_found', message: 'Not found' } }));
    return;
  }

  const requestId = `req_${++requestCounter}_${Date.now()}`;
  const totalTimer = createTimer();
  let classifyMs = 0;
  let tier = null;

  try {
    // Parse request body
    const body = await readBody(req);
    let request;

    try {
      request = JSON.parse(body);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Invalid JSON' } }));
      return;
    }

    // Check for explicit model override
    const modelOverride = request.model ? MODEL_OVERRIDES[request.model] : null;

    if (modelOverride) {
      tier = modelOverride;
      logger.info('model override', { requestId, model: request.model, tier });
    } else {
      // Classify the request
      const classifyTimer = createTimer();
      tier = await classify(request.messages || [], request.system || '');
      classifyMs = classifyTimer();
      logger.info('classified', { requestId, tier, classifyMs });
    }

    tierCounts[tier] = (tierCounts[tier] || 0) + 1;

    // Route to backend
    const response = await route(tier, request);
    const totalMs = totalTimer();

    logger.info('complete', { requestId, tier, totalMs });

    // Record metrics (non-blocking)
    recordRequest({
      requestId,
      tier,
      model: TIERS[tier]?.model,
      classifyMs,
      totalMs,
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens
    }).catch(() => {});

    // Send response
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'X-Tier': tier,
      'X-Classify-Ms': String(classifyMs),
      'X-Total-Ms': String(totalMs),
      ...CORS_HEADERS
    });
    res.end(JSON.stringify(response));

  } catch (err) {
    const totalMs = totalTimer();
    logger.error('request failed', { requestId, tier, error: err.message, totalMs });

    recordRequest({
      requestId,
      tier: tier || 'unknown',
      model: tier ? TIERS[tier]?.model : undefined,
      classifyMs,
      totalMs,
      error: err.message
    }).catch(() => {});

    res.writeHead(500, { 'Content-Type': 'application/json', ...CORS_HEADERS });
    res.end(JSON.stringify({
      error: {
        type: 'api_error',
        message: err.message
      }
    }));
  }
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

server.listen(PORT, () => {
  logger.info('llm-router started', {
    port: PORT,
    tiers: Object.keys(TIERS).map(k => ({
      tier: k,
      model: TIERS[k].model,
      type: TIERS[k].type
    }))
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('shutting down');
  server.close(() => process.exit(0));
});

process.on('SIGINT', () => {
  logger.info('shutting down');
  server.close(() => process.exit(0));
});
