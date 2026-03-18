import { classify } from '../classifier.mjs';

const TESTS = [
  // T1 - simple/mechanical
  { prompt: 'ping', expected: 'T1', label: 'heartbeat ping' },
  { prompt: 'Are you alive?', expected: 'T1', label: 'status check' },
  { prompt: 'yes or no: is 5 > 3?', expected: 'T1', label: 'yes/no question' },

  // T2 - routine/moderate
  { prompt: 'Summarize this text: The quick brown fox jumps over the lazy dog. This is a simple sentence used for testing.', expected: 'T2', label: 'summarization' },
  { prompt: 'Translate "hello world" to Spanish.', expected: 'T2', label: 'translation' },
  { prompt: 'Extract the names from: John met Mary at the store. Bob was there too.', expected: 'T2', label: 'data extraction' },

  // T3 - complex/agentic
  { prompt: 'Write a Node.js function that parses a CSV file and returns an array of objects.', expected: 'T3', label: 'code writing' },
  { prompt: 'Research and explain the differences between RSA and ECDSA encryption.', expected: 'T3', label: 'research/analysis' },
  { prompt: 'Review this pull request and suggest improvements to the error handling.', expected: 'T3', label: 'code review' },

  // T4 - critical/expert
  { prompt: 'Design a fault-tolerant distributed system architecture for 10M daily active users with 99.99% uptime requirements.', expected: 'T4', label: 'architecture design' },
  { prompt: 'What are the security implications of this authentication flow? Analyze for OWASP top 10 vulnerabilities.', expected: 'T4', label: 'security analysis' },
];

let passed = 0;
let failed = 0;
const results = [];

console.log('Running classification accuracy tests...\n');

for (const test of TESTS) {
  try {
    const actual = await classify(
      [{ role: 'user', content: test.prompt }],
      ''
    );

    const ok = actual === test.expected;
    if (ok) passed++;
    else failed++;

    results.push({ ...test, actual, ok });

    const icon = ok ? '✓' : '✗';
    const label = ok ? '' : ` (expected ${test.expected}, got ${actual})`;
    console.log(`  ${icon} [${test.expected}] ${test.label}${label}`);
  } catch (err) {
    failed++;
    results.push({ ...test, actual: 'ERROR', ok: false, error: err.message });
    console.log(`  ✗ [${test.expected}] ${test.label} — ERROR: ${err.message}`);
  }
}

const total = TESTS.length;
const accuracy = ((passed / total) * 100).toFixed(1);

console.log(`\nResults: ${passed}/${total} passed (${accuracy}% accuracy)`);

if (failed > 0) {
  process.exit(1);
}
