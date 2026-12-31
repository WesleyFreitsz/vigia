import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Site } from '../core/models';
import { UptimePipe } from '../core/pipes';
import { TideDays } from './tide-days';

@Component({
  selector: 'app-tide-board',
  imports: [UptimePipe, RouterLink, TideDays],
  templateUrl: './tide-board.html',
  styleUrl: './tide-board.css',
  host: { class: 'pine' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TideBoard {
  readonly sites = input.required<Site[]>();
}
