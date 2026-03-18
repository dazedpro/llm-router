// Environment-configurable tier settings
export const TIERS = {
  T1: {
    label: 'T1',
    type: 'ollama',
    baseUrl: process.env.T1_URL || 'http://localhost:11434/v1',
    model: process.env.T1_MODEL || 'qwen3:4b',
    description: 'Local Ollama - fast, free, good for simple tasks'
  },
  T2: {
    label: 'T2',
    type: 'claude-cli',
    model: process.env.T2_MODEL || 'claude-haiku-4-5-20251001',
    description: 'Claude Haiku - summaries, simple drafts, routine tasks'
  },
  T3: {
    label: 'T3',
    type: 'claude-cli',
    model: process.env.T3_MODEL || 'claude-sonnet-4-6',
    description: 'Claude Sonnet - code, analysis, research, agent work'
  },
  T4: {
    label: 'T4',
    type: 'claude-cli',
    model: process.env.T4_MODEL || 'claude-opus-4-6',
    description: 'Claude Opus - architecture, strategy, complex reasoning'
  }
};

export const CLASSIFIER = {
  baseUrl: process.env.CLASSIFIER_URL || 'http://localhost:11434/v1',
  model: process.env.CLASSIFIER_MODEL || 'qwen3:0.6b',
  timeoutMs: parseInt(process.env.CLASSIFIER_TIMEOUT_MS || '5000'),
  fallbackTier: 'T3'
};

// Map explicit model names → tier (bypass classifier)
export const MODEL_OVERRIDES = {
  'claude-opus-4-6': 'T4',
  'claude-opus-4-5': 'T4',
  'claude-sonnet-4-6': 'T3',
  'claude-sonnet-4-5': 'T3',
  'claude-haiku-4-5-20251001': 'T2',
  'claude-haiku-4-5': 'T2',
  'qwen3:4b': 'T1',
  'qwen3:0.6b': 'T1',
  'local': 'T1'
};
