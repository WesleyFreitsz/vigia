import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_DAYS, readHistory } from './history.js';

const now = new Date('2026-12-10T15:00:00Z');

test('divide a queda entre os dias de Brasília e ignora o que veio antes do cadastro', () => {
  const { days, uptime } = readHistory(
    [
      { startedAt: new Date('2026-12-09T02:30:00Z'), endedAt: new Date('2026-12-09T04:00:00Z') },
      { startedAt: new Date('2026-12-10T14:50:00Z'), endedAt: null },
    ],
    new Date('2026-12-08T15:00:00Z'),
    now,
  );
  assert.equal(days.length, HISTORY_DAYS);
  assert.deepEqual(days.slice(-4), [null, 1800, 3600, 600]);
  assert.equal(uptime, 1 - 6000 / (2 * 86_400));
});

test('queda aberta antes da janela conta só dentro dela', () => {
  const { days } = readHistory(
    [{ startedAt: new Date('2026-01-01T00:00:00Z'), endedAt: null }],
    new Date('2026-01-01T00:00:00Z'),
    now,
  );
  assert.equal(days[0], 86_400);
  assert.equal(days.at(-1), 12 * 3600);
});
