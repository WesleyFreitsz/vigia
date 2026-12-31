import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Site } from '../core/models';
import { countDown, describeState, percent } from '../core/wording';

@Component({
  selector: 'app-house-list',
  imports: [RouterLink],
  templateUrl: './house-list.html',
  styleUrl: './house-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HouseList {
  readonly name = input.required<string>();
  readonly sites = input.required<Site[]>();
  readonly selected = input<string>();

  protected readonly summary = computed(() => countDown(this.sites()));
  protected readonly storm = computed(() => this.sites().some(({ status }) => status === 'down'));
  protected readonly rows = computed(() =>
    this.sites().map((site) => ({
      id: site.id,
      name: site.name,
      state: describeState(site),
      uptime: percent(site.uptime),
      light: site.slow ? 'slow' : site.status,
    })),
  );
}
