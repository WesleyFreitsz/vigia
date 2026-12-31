import type { TidePoint, TideRange } from '../core/models';

const MINUTE_MS = 60_000;
const DAY_SECONDS = 24 * 60 * 60;
const SHALLOWEST = 0.22;

export const TIDE_STEP_MS: Record<TideRange, number> = {
  '24h': 10 * MINUTE_MS,
  '7d': 60 * MINUTE_MS,
  '90d': 24 * 60 * MINUTE_MS,
};

export const tideLevel = (secondsDown: number) =>
  secondsDown === 0 ? 1 : 1 - SHALLOWEST - (0.96 - SHALLOWEST) * Math.sqrt(secondsDown / DAY_SECONDS);

export function carve(days: (number | null)[]): { grooves: string; water: string; low: string } {
  const slot = (index: number, top: number) => `M${index + 0.17} 1V${top.toFixed(3)}h.66V1z`;
  const paths = { grooves: '', water: '', low: '' };
  days.forEach((seconds, index) => {
    paths.grooves += slot(index, 0);
    if (seconds === null) return;
    paths[seconds > 0 ? 'low' : 'water'] += slot(index, 1 - tideLevel(seconds));
  });
  return paths;
}

export function niceTop(highest: number): number {
  const unit = 10 ** Math.floor(Math.log10(Math.max(highest, 10)));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((step) => step * unit).find((top) => top >= highest) ?? 10 * unit;
}

export interface Tide {
  start: number;
  end: number;
  top: number;
  line: string;
  water: string;
  silences: string;
}

export function drawTide(points: TidePoint[], step: number): Tide {
  const times = points.map(({ at }) => Date.parse(at));
  const start = times[0] ?? 0;
  const end = Math.max(times.at(-1) ?? 0, start + step);
  const top = niceTop(Math.max(0, ...points.map(({ ms }) => ms ?? 0)));
  const tide: Tide = { start, end, top, line: '', water: '', silences: '' };

  let stretch: string[] = [];
  let from = 0;
  const across = (time: number) => (((time - start) / (end - start)) * 1000).toFixed(1);
  const close = (until: number) => {
    if (stretch.length === 0) return;
    const path = stretch.length === 1 ? `${stretch[0]} h2` : stretch.join(' L');
    tide.line += `M${path}`;
    tide.water += `M${path} L${across(until)} 100 L${across(from)} 100z`;
    stretch = [];
  };

  points.forEach(({ ms }, index) => {
    const [time, before] = [times[index], times[index - 1]];
    if (before !== undefined && time - before > 2.5 * step) close(before);
    if (ms === null) {
      close(before ?? time);
      tide.silences += `M${across(time)} 100V88`;
      return;
    }
    if (stretch.length === 0) from = time;
    stretch.push(`${across(time)} ${(100 - (ms / top) * 100).toFixed(1)}`);
  });
  close(times.at(-1) ?? 0);
  return tide;
}

export function nearest(points: TidePoint[], time: number): TidePoint | undefined {
  const distance = ({ at }: TidePoint) => Math.abs(Date.parse(at) - time);
  return points.reduce<TidePoint | undefined>(
    (best, point) => (best && distance(best) <= distance(point) ? best : point),
    undefined,
  );
}
