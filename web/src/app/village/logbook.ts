import { ChangeDetectionStrategy, Component, computed, input, viewChild } from '@angular/core';
import type { Incident } from '../core/models';
import { MomentPipe, OutagePipe } from '../core/pipes';
import { IncidentSheet } from './incident-sheet';

@Component({
  selector: 'app-logbook',
  imports: [IncidentSheet, MomentPipe, OutagePipe],
  templateUrl: './logbook.html',
  styleUrl: './logbook.css',
  host: { class: 'paper' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Logbook {
  readonly incidents = input.required<Incident[]>();
  readonly oneHouse = input(false);

  protected readonly blank = computed(() =>
    this.oneHouse() ? 'Nenhuma queda desta casa nos últimos 90 dias.' : 'Nenhuma queda nos últimos 90 dias.',
  );
  protected readonly sheet = viewChild.required(IncidentSheet);
}
