import { describeCertificate, describeState, duration, percent } from './wording';

const site = {
  id: 's1',
  status: 'up' as const,
  slow: false,
  cause: null,
  statusCode: 200,
  lastCheckedAt: null,
  lastDurationMs: 182,
  certExpiresAt: null,
};

it('diz a situação da casa com a causa', () => {
  expect(describeState(site)).toBe('No ar, 182 ms');
  expect(describeState({ ...site, slow: true, lastDurationMs: 3120 })).toBe('Lento, 3,1 s');
  expect(describeState({ ...site, status: 'down', cause: 'http', statusCode: 503 })).toBe(
    'Fora do ar: código HTTP 503',
  );
});

it('nunca arredonda para 100% um site que caiu', () => {
  expect(percent(0.99999)).toBe('99,99%');
  expect(percent(1)).toBe('100%');
  expect(percent(null)).toBe('sem dados');
});

it('conta o tempo em unidades de gente', () => {
  expect([42, 260 * 60, 24 * 3600, 52 * 3600].map(duration)).toEqual([
    '42 s',
    '4 h 20 min',
    '1 dia',
    '2 dias e 4 h',
  ]);
});

it('avisa quando o certificado vence', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  expect(describeCertificate('2027-01-09T13:00:00Z', now)).toBe('Vence em 9 dias');
  expect(describeCertificate('2026-12-31T13:00:00Z', now)).toBe('Vence hoje');
  expect(describeCertificate('2026-12-30T00:00:00Z', now)).toBe('Vencido');
});
