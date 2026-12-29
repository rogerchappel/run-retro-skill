import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunRetro, formatRetroReport, redact } from '../src/index.js';
test('groups decisions evidence risks and next actions', () => {
  const retro = createRunRetro({ events: [{ type: 'decision', message: 'Use CLI' }, { type: 'verification', command: 'npm test', status: 'passed' }, { type: 'next', message: 'Open PR' }] });
  assert.equal(retro.decisions[0], 'Use CLI');
  assert.equal(retro.evidence[0], 'npm test: passed');
  assert.equal(retro.nextActions[0], 'Open PR');
});
test('adds a risk when verification is missing', () => {
  const retro = createRunRetro({ events: [{ type: 'decision', message: 'Ship docs' }] });
  assert.match(retro.risks[0], /No verification/);
});
test('keeps blocked failures as risks', () => {
  const retro = createRunRetro({ events: [{ type: 'verification', status: 'failed', message: 'npm test failed' }] });
  assert.equal(retro.risks[0], 'npm test failed');
});
test('redacts obvious tokens', () => {
  assert.equal(redact('token=abc123'), '[REDACTED]');
});
test('redacts modern GitHub and npm tokens', () => {
  const githubToken = 'github_pat_' + 'A'.repeat(82);
  const npmToken = 'npm_' + 'B'.repeat(36);
  assert.equal(redact(`github: ${githubToken}, npm: ${npmToken}`), 'github: [REDACTED], npm: [REDACTED]');
});
test('redacts the supplied outcome', () => {
  const retro = createRunRetro({
    outcome: 'token=abc123',
    events: [{ type: 'verification', command: 'npm test', status: 'passed' }]
  });
  assert.equal(retro.outcome, '[REDACTED]');
});
test('rejects a non-object input with a deterministic error', () => {
  assert.throws(() => createRunRetro(null), {
    name: 'TypeError',
    message: 'Run retro input must be an object.'
  });
});
test('rejects invalid event entries with their index', () => {
  assert.throws(() => createRunRetro({ events: [null] }), {
    name: 'TypeError',
    message: 'Run retro event at index 0 must be an object.'
  });
});
test('rejects an events value that is not an array', () => {
  assert.throws(() => createRunRetro({ events: {} }), {
    name: 'TypeError',
    message: 'Run retro events must be an array.'
  });
});
test('rejects non-string objective and outcome fields', () => {
  for (const [field, value] of [['objective', { name: 'build' }], ['outcome', ['ready']]]) {
    assert.throws(() => createRunRetro({ [field]: value }), {
      name: 'TypeError',
      message: `Run retro ${field} must be a string.`
    });
  }
});
test('rejects non-string event times with their index', () => {
  assert.throws(() => createRunRetro({ events: [
    { type: 'decision', message: 'Keep this event valid' },
    { type: 'next', message: 'Ship it', time: { day: 1 } }
  ] }), {
    name: 'TypeError',
    message: 'Run retro event at index 1 time must be a string.'
  });
});
test('preserves deterministic redaction and report output for valid optional strings', () => {
  const retro = createRunRetro({
    objective: 'Review token=objective-secret',
    outcome: 'token=outcome-secret',
    events: [
      { type: 'decision', message: 'Ship token=message-secret', time: '2026-08-08T14:00:00Z' },
      { type: 'verification', command: 'npm test', status: 'passed' }
    ]
  });

  assert.equal(retro.objective, 'Review [REDACTED]');
  assert.equal(retro.outcome, '[REDACTED]');
  assert.deepEqual(retro.timeline, [
    '2026-08-08T14:00:00Z decision: Ship [REDACTED]',
    'unknown verification: '
  ]);
  assert.equal(formatRetroReport(retro), [
    '# Run Retro',
    'Objective: Review [REDACTED]',
    'Outcome: [REDACTED]',
    'Decisions:',
    '- Ship [REDACTED]',
    'Evidence:',
    '- npm test: passed',
    'Risks:',
    '- none',
    'Next actions:',
    '- none'
  ].join('\n'));
});
test('rejects unknown event types', () => {
  assert.throws(() => createRunRetro({ events: [{ type: 'note', message: 'Remember this' }] }), {
    name: 'TypeError',
    message: 'Run retro event at index 0 has unsupported type "note".'
  });
});
test('requires non-empty messages for message events', () => {
  for (const type of ['decision', 'risk', 'next']) {
    assert.throws(() => createRunRetro({ events: [{ type, message: '  ' }] }), {
      name: 'TypeError',
      message: `Run retro ${type} event at index 0 requires a non-empty message.`
    });
  }
});
test('requires verification status and useful evidence text', () => {
  assert.throws(() => createRunRetro({ events: [{ type: 'verification', command: 'npm test' }] }), {
    name: 'TypeError',
    message: 'Run retro verification event at index 0 requires a non-empty status.'
  });
  assert.throws(() => createRunRetro({ events: [{ type: 'verification', status: 'passed' }] }), {
    name: 'TypeError',
    message: 'Run retro verification event at index 0 requires a non-empty command or message.'
  });
});
test('unknown verification evidence cannot produce a ready outcome', () => {
  const retro = createRunRetro({
    outcome: 'ready',
    events: [{ type: 'verification', command: 'npm test', status: 'unknown' }]
  });
  assert.equal(retro.outcome, 'needs-follow-up');
  assert.deepEqual(retro.risks, ['Verification status is unknown: npm test.']);
});
test('failed verification overrides a caller-supplied success-like outcome', () => {
  const retro = createRunRetro({
    outcome: 'passed',
    events: [{ type: 'verification', command: 'npm test', status: 'failed' }]
  });
  assert.equal(retro.outcome, 'needs-follow-up');
  assert.equal(formatRetroReport(retro), [
    '# Run Retro',
    'Objective: unspecified',
    'Outcome: needs-follow-up',
    'Decisions:',
    '- none',
    'Evidence:',
    '- npm test: failed',
    'Risks:',
    '- Verification status is failed: npm test.',
    'Next actions:',
    '- none'
  ].join('\n'));
});
test('unknown verification overrides any caller-supplied outcome', () => {
  const retro = createRunRetro({
    outcome: 'complete',
    events: [{ type: 'verification', command: 'npm test', status: 'unknown' }]
  });
  assert.equal(retro.outcome, 'needs-follow-up');
});
test('formatted reports never contain undefined values', () => {
  const report = formatRetroReport(createRunRetro({ events: [] }));
  assert.doesNotMatch(report, /undefined/);
});

test('escapes multiline Markdown syntax without changing report hierarchy', () => {
  const report = formatRetroReport({
    objective: 'Build **release**\n# Injected heading',
    outcome: '[ready](https://example.com)\n> quoted outcome',
    decisions: ['Ship `now`\nRisks:\n- hidden risk'],
    evidence: ['npm test: passed\n1. forged evidence'],
    risks: ['Use <unsafe@example.com>\n---'],
    nextActions: ['Review _carefully_\n+ forged action']
  });

  assert.equal(report, [
    '# Run Retro',
    'Objective: Build \\*\\*release\\*\\*<br>',
    '  \\# Injected heading',
    'Outcome: \\[ready\\]\\(https://example.com\\)<br>',
    '  \\> quoted outcome',
    'Decisions:',
    '- Ship \\`now\\`<br>',
    '  Risks:<br>',
    '  \\- hidden risk',
    'Evidence:',
    '- npm test: passed<br>',
    '  1\\. forged evidence',
    'Risks:',
    '- Use \\<unsafe@example.com\\><br>',
    '  \\-\\-\\-',
    'Next actions:',
    '- Review \\_carefully\\_<br>',
    '  \\+ forged action'
  ].join('\n'));
  assert.equal((report.match(/^# /gm) ?? []).length, 1);
  assert.equal((report.match(/^Risks:$/gm) ?? []).length, 1);
  assert.equal((report.match(/^- /gm) ?? []).length, 4);
});

test('keeps redaction effective before Markdown-safe rendering', () => {
  const retro = createRunRetro({
    objective: 'Audit token=objective-secret\n# fake',
    events: [
      { type: 'decision', message: 'Do **not** expose token=decision-secret\n- fake' },
      { type: 'verification', command: 'npm test', status: 'passed' }
    ]
  });

  const report = formatRetroReport(retro);
  assert.doesNotMatch(report, /objective-secret|decision-secret/);
  assert.match(report, /Objective: Audit \[REDACTED\]<br>\n  \\# fake/);
  assert.match(report, /- Do \\\*\\\*not\\\*\\\* expose \[REDACTED\]<br>\n  \\- fake/);
});

test('redacts colon and JSON key-value secrets while preserving surrounding text', () => {
  assert.equal(redact('token: abc123'), 'token: [REDACTED]');
  assert.equal(redact('{"token":"abc123", "password": "p@ss word"}'), '{"token":"[REDACTED]", "password": "[REDACTED]"}');
  assert.equal(redact('ordinary text stays visible'), 'ordinary text stays visible');
});

test('redacts GitHub OAuth and OpenAI-style tokens in text and report fields', () => {
  const githubToken = 'gho_' + 'C'.repeat(36);
  const openaiToken = 'sk-' + 'D'.repeat(40);
  assert.equal(
    redact(`before ${githubToken} between ${openaiToken} after`),
    'before [REDACTED] between [REDACTED] after'
  );

  const retro = createRunRetro({
    objective: `Review ${githubToken} carefully`,
    outcome: `Use ${openaiToken} safely`,
    events: [
      { type: 'decision', message: `Keep ${githubToken} private` },
      { type: 'verification', command: `run ${openaiToken}`, status: 'passed' }
    ]
  });
  assert.equal(retro.objective, 'Review [REDACTED] carefully');
  assert.equal(retro.outcome, 'Use [REDACTED] safely');
  assert.equal(retro.decisions[0], 'Keep [REDACTED] private');
  assert.equal(retro.evidence[0], 'run [REDACTED]: passed');
  const report = formatRetroReport(retro);
  assert.doesNotMatch(report, /gho_C|sk-D/);
  assert.match(report, /Objective: Review \[REDACTED\] carefully/);
  assert.match(report, /Outcome: Use \[REDACTED\] safely/);
});
