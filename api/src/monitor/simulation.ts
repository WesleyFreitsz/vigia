import type { ProbeResult } from './probe.js';

interface Script {
  usualMs: number;
  cycleSeconds?: number;
  down?: { from: number; to: number; cause: ProbeResult['cause']; statusCode: number | null };
  slow?: { from: number; to: number; ms: number };
  certificateDays?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const scripts: Record<string, Script> = {
  padaria: { usualMs: 180 },
  velas: { usualMs: 340, certificateDays: 9 },
  pousada: { usualMs: 420, cycleSeconds: 200, slow: { from: 60, to: 150, ms: 3100 } },
  radio: {
    usualMs: 260,
    cycleSeconds: 420,
    down: { from: 240, to: 290, cause: 'timeout', statusCode: null },
  },
  correio: {
    usualMs: 150,
    cycleSeconds: 180,
    down: { from: 40, to: 90, cause: 'http', statusCode: 503 },
  },
  escola: { usualMs: 610 },
};

export const SCRIPT_NAMES = Object.keys(scripts);

export function simulate(name: string, now: Date): ProbeResult {
  const script = scripts[name] ?? { usualMs: 200 };
  const seconds = now.getTime() / 1000;
  const moment = seconds % (script.cycleSeconds ?? 1);
  const inside = (range?: { from: number; to: number }) =>
    range !== undefined && moment >= range.from && moment < range.to;
  const certExpiresAt = script.certificateDays
    ? new Date(Math.ceil(now.getTime() / DAY_MS + script.certificateDays) * DAY_MS)
    : null;

  if (script.down && inside(script.down)) {
    const { cause, statusCode } = script.down;
    return { cause, statusCode, certExpiresAt, durationMs: cause === 'timeout' ? 10_000 : script.usualMs };
  }
  const base = script.slow && inside(script.slow) ? script.slow.ms : script.usualMs;
  const swell = 1 + 0.22 * Math.sin(seconds / 47) + 0.12 * Math.sin(seconds / 11 + base);
  return { cause: null, statusCode: 200, certExpiresAt, durationMs: Math.round(base * swell) };
}
