const LEVEL = process.env.LOG_LEVEL || 'info';
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const currentLevel = LEVELS[LEVEL] ?? 1;

function log(level, msg, data) {
  if ((LEVELS[level] ?? 0) < currentLevel) return;
  const line = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...(data || {})
  };
  const out = level === 'error' ? process.stderr : process.stdout;
  out.write(JSON.stringify(line) + '\n');
}

export const logger = {
  debug: (msg, data) => log('debug', msg, data),
  info:  (msg, data) => log('info',  msg, data),
  warn:  (msg, data) => log('warn',  msg, data),
  error: (msg, data) => log('error', msg, data)
};
