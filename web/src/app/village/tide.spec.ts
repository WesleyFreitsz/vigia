import type { TidePoint } from '../core/models';
import { carve, drawTide, nearest, niceTop, tideLevel, TIDE_STEP_MS } from './tide';

const start = Date.parse('2026-12-30T00:00:00.000Z');
const tideAt = (minutes: number, ms: number | null): TidePoint => ({
  at: new Date(start + minutes * 60_000).toISOString(),
  ms,
});

describe('tábua de marés', () => {
  it('queda curta já aparece e o dia inteiro fora fica quase seco', () => {
    expect(tideLevel(0)).toBe(1);
    expect(tideLevel(60)).toBeLessThan(0.78);
    expect(tideLevel(24 * 60 * 60)).toBeCloseTo(0.04);
  });

  it('dia sem vigia fica só com o entalhe', () => {
    const { grooves, water, low } = carve([null, 0, 600]);
    expect(grooves.match(/M/g)).toHaveLength(3);
    expect(water).toMatch(/^M1\.17 [^M]*$/);
    expect(low).toMatch(/^M2\.17 [^M]*$/);
  });
});

describe('linha da maré', () => {
  const step = TIDE_STEP_MS['24h'];

  it('corta a linha quando o site não respondeu', () => {
    const { line, silences } = drawTide(
      [tideAt(0, 100), tideAt(10, 120), tideAt(20, null), tideAt(30, 90)],
      step,
    );
    expect(line.match(/M/g)).toHaveLength(2);
    expect(silences.match(/M/g)).toHaveLength(1);
  });

  it('não inventa resposta para o tempo em que ninguém consultou', () => {
    const everyQuarter = [0, 10, 30, 40, 60].map((minutes) => tideAt(minutes, 100));
    expect(drawTide(everyQuarter, step).line.match(/M/g)).toHaveLength(1);
    expect(drawTide([...everyQuarter, tideAt(180, 100)], step).line.match(/M/g)).toHaveLength(2);
  });

  it('arredonda o topo da régua e acha o ponto mais perto', () => {
    expect([90, 212, 640, 3100].map(niceTop)).toEqual([100, 300, 800, 4000]);
    expect(nearest([tideAt(0, 1), tideAt(10, 2)], start + 6 * 60_000)?.ms).toBe(2);
  });
});
