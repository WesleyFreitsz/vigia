import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Site } from '../core/models';
import { percent } from '../core/wording';
import { carve } from './tide';

@Component({
  selector: 'app-tide-days',
  template: `
    <svg viewBox="0 0 90 1" preserveAspectRatio="none" role="img" [attr.aria-label]="summary()">
      <path class="grooves" [attr.d]="marks().grooves" />
      <path class="water" [attr.d]="marks().water" />
      <path class="low" [attr.d]="marks().low" />
    </svg>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      height: 3.5rem;
    }

    :host::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(
        rgb(28 8 0 / 50%),
        transparent 26%,
        transparent 70%,
        rgb(255 236 196 / 16%)
      );
      pointer-events: none;
    }

    svg {
      display: block;
      width: 100%;
      height: 100%;
      filter: drop-shadow(0.6px 1px 0 rgb(255 222 168 / 75%)) drop-shadow(-0.4px -0.8px 0 rgb(40 14 2 / 70%));
    }

    .grooves {
      fill: #4a2a10;
    }

    .water {
      fill: #0f5b6d;
    }

    .low {
      fill: #c6301c;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TideDays {
  readonly site = input.required<Site>();

  protected readonly marks = computed(() => carve(this.site().days));
  protected readonly summary = computed(() => {
    const { days, uptime } = this.site();
    const bad = days.filter((seconds) => seconds).length;
    const outages =
      bad === 0 ? 'nenhum dia com queda' : bad === 1 ? '1 dia com queda' : `${bad} dias com queda`;
    return `Últimos 90 dias: ${percent(uptime)} no ar, ${outages}.`;
  });
}
