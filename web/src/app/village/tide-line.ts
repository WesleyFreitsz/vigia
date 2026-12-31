import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { LiveVillage } from '../core/live-village';
import type { TidePoint, TideRange } from '../core/models';
import { responseTime } from '../core/wording';
import { LoadError } from '../shared/load-error';
import { drawTide, nearest, TIDE_STEP_MS } from './tide';

const RANGES: { id: TideRange; label: string }[] = [
  { id: '24h', label: '24 horas' },
  { id: '7d', label: '7 dias' },
  { id: '90d', label: '90 dias' },
];

const withHour = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const onlyDay = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Sao_Paulo',
});

@Component({
  selector: 'app-tide-line',
  imports: [LoadError],
  templateUrl: './tide-line.html',
  styleUrl: './tide-line.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TideLine {
  readonly siteId = input.required<string>();

  protected readonly ranges = RANGES;
  protected readonly range = signal<TideRange>('24h');
  protected readonly points = httpResource<TidePoint[]>(() => {
    const source = this.live.source();
    return source && `${source.details}/sites/${this.siteId()}/tide?range=${this.range()}`;
  });
  protected readonly step = computed(() => TIDE_STEP_MS[this.range()]);
  protected readonly tide = computed(() => {
    const points = this.points.hasValue() ? this.points.value() : [];
    return points.some(({ ms }) => ms !== null) ? drawTide(points, this.step()) : null;
  });
  protected readonly edges = computed(() => {
    const tide = this.tide();
    return (
      tide && {
        from: this.dateOf(tide.start),
        to: this.dateOf(tide.end),
        top: responseTime(tide.top),
        half: responseTime(tide.top / 2),
      }
    );
  });
  protected readonly summary = computed(() => {
    const answered = (this.points.hasValue() ? this.points.value() : []).filter(({ ms }) => ms !== null);
    if (answered.length === 0) return '';
    const times = answered.map(({ ms }) => ms ?? 0);
    const average = times.reduce((sum, ms) => sum + ms, 0) / times.length;
    return `Média de ${responseTime(average)}, pico de ${responseTime(Math.max(...times))}.`;
  });
  protected readonly moment = linkedSignal(() => this.tide()?.end ?? 0);
  protected readonly buoy = computed(() => {
    const [tide, points] = [this.tide(), this.points.hasValue() ? this.points.value() : []];
    const point = tide && nearest(points, this.moment());
    if (!tide || !point) return null;
    const time = Date.parse(point.at);
    return {
      left: ((time - tide.start) / (tide.end - tide.start)) * 100,
      top: point.ms === null ? 100 : 100 - (point.ms / tide.top) * 100,
      text: `${this.dateOf(time)}: ${point.ms === null ? 'sem resposta' : responseTime(point.ms)}`,
    };
  });

  private readonly live = inject(LiveVillage);

  protected slide(event: Event): void {
    this.moment.set((event.target as HTMLInputElement).valueAsNumber);
  }

  private dateOf(time: number): string {
    return (this.range() === '90d' ? onlyDay : withHour).format(time).replace(/\./g, '').replace(',', ' às');
  }
}
