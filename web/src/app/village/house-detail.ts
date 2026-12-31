import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Site } from '../core/models';
import { UptimePipe } from '../core/pipes';
import { describeCertificate, describeState, duration, everyText } from '../core/wording';
import { TideDays } from './tide-days';
import { TideLine } from './tide-line';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'America/Sao_Paulo',
});

@Component({
  selector: 'app-house-detail',
  imports: [DatePipe, RouterLink, TideDays, TideLine, UptimePipe],
  templateUrl: './house-detail.html',
  styleUrl: './house-detail.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HouseDetail {
  readonly site = input.required<Site>();
  readonly editable = input(false);
  readonly edit = output();
  readonly remove = output();

  protected readonly state = computed(() => describeState(this.site()));
  protected readonly interval = computed(() => everyText(this.site().intervalSeconds));
  protected readonly certificate = computed(() => describeCertificate(this.site().certExpiresAt, Date.now()));
  protected readonly notch = signal(89);
  protected readonly notchText = computed(() => {
    const index = this.notch();
    const seconds = this.site().days[index];
    const date = day.format(Date.now() - (89 - index) * DAY_MS);
    if (seconds === null || seconds === undefined) return `${date}: ainda não era vigiado`;
    return `${date}: ${seconds === 0 ? 'sem queda' : `${duration(seconds)} fora do ar`}`;
  });

  protected slide(event: Event): void {
    this.notch.set((event.target as HTMLInputElement).valueAsNumber);
  }
}
