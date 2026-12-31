import { Pipe, type PipeTransform } from '@angular/core';
import type { Incident } from './models';
import { describeCause, duration, percent } from './wording';

const format = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export const momentText = (at: string) => format.format(new Date(at)).replace(',', ' às');

@Pipe({ name: 'uptime' })
export class UptimePipe implements PipeTransform {
  transform(uptime: number | null): string {
    return percent(uptime);
  }
}

@Pipe({ name: 'moment' })
export class MomentPipe implements PipeTransform {
  transform(at: string): string {
    return momentText(at);
  }
}

@Pipe({ name: 'outage' })
export class OutagePipe implements PipeTransform {
  transform({ startedAt, endedAt, cause, statusCode }: Incident): string {
    const reason = describeCause(cause, statusCode);
    if (!endedAt) return `Ainda fora do ar: ${reason}`;
    return `Fora por ${duration((Date.parse(endedAt) - Date.parse(startedAt)) / 1000)}: ${reason}`;
  }
}
