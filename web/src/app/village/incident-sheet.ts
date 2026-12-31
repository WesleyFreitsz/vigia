import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { LiveVillage } from '../core/live-village';
import type { Incident, IncidentPage } from '../core/models';
import { momentText, OutagePipe } from '../core/pipes';
import { describeEntry } from '../core/wording';
import { LoadError } from '../shared/load-error';

@Component({
  selector: 'app-incident-sheet',
  imports: [DatePipe, LoadError, OutagePipe],
  templateUrl: './incident-sheet.html',
  styleUrl: './incident-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncidentSheet {
  protected readonly incident = signal<Incident | undefined>(undefined);
  protected readonly page = httpResource<IncidentPage>(() => {
    const [source, incident] = [this.live.source(), this.incident()];
    return source && incident && `${source.details}/incidents/${incident.id}`;
  });
  protected readonly current = computed(() => (this.page.hasValue() ? this.page.value() : this.incident()));
  protected readonly period = computed(() => {
    const incident = this.current();
    if (!incident) return '';
    const start = `Começou em ${momentText(incident.startedAt)}`;
    return incident.endedAt ? `${start} e terminou em ${momentText(incident.endedAt)}.` : `${start}.`;
  });
  protected readonly entries = computed(() =>
    this.page.hasValue()
      ? this.page.value().entries.map((entry) => ({ at: entry.at, text: describeEntry(entry) }))
      : [],
  );

  private readonly live = inject(LiveVillage);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(incident: Incident): void {
    this.incident.set({ ...incident });
    this.dialog().nativeElement.showModal();
  }
}
