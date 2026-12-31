import { ViewportScroller } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { LiveVillage } from '../core/live-village';
import type { Site, SiteStatus } from '../core/models';
import { describeState } from '../core/wording';
import { Lookout } from '../scene/lookout';
import { LoadError } from '../shared/load-error';
import { HouseDetail } from './house-detail';
import { HouseList } from './house-list';
import { Logbook } from './logbook';
import { SeaSound } from './sea-sound';
import { TideBoard } from './tide-board';

@Component({
  selector: 'app-village-board',
  imports: [HouseDetail, HouseList, LoadError, Logbook, Lookout, TideBoard],
  templateUrl: './village-board.html',
  styleUrl: './village-board.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VillageBoard {
  readonly selected = input<string>();
  readonly listTitle = input<string>();
  readonly editable = input(false);
  readonly add = output();
  readonly edit = output<Site>();
  readonly remove = output<Site>();

  protected readonly live = inject(LiveVillage);
  protected readonly village = this.live.village;
  protected readonly sites = computed(() => (this.village.hasValue() ? this.village.value().sites : []));
  protected readonly house = computed(() => this.sites().find(({ id }) => id === this.selected()));
  protected readonly incidents = computed(() => {
    const [all, house] = [this.village.hasValue() ? this.village.value().incidents : [], this.house()];
    return house ? all.filter(({ siteId }) => siteId === house.id) : all;
  });
  protected readonly news = signal('');
  protected readonly sounding = signal(false);

  private readonly router = inject(Router);
  private readonly sound = new SeaSound();
  private statuses = new Map<string, SiteStatus>();

  constructor() {
    inject(ViewportScroller).setOffset(() => [0, innerHeight * 0.4]);
    inject(DestroyRef).onDestroy(() => this.sound.stop());
    effect(() => {
      const sites = this.sites();
      for (const site of sites) {
        const before = this.statuses.get(site.id);
        if (!before || before === site.status) continue;
        if (site.status === 'down') this.announce(`${site.name}. ${describeState(site)}.`, 'horn');
        if (before === 'down' && site.status === 'up') this.announce(`${site.name} voltou ao ar.`, 'bell');
      }
      this.statuses = new Map(sites.map(({ id, status }) => [id, status]));
      this.sound.roughen(sites.some(({ status }) => status === 'down'));
    });
  }

  protected select(casa: string): void {
    void this.router.navigate([], { queryParams: { casa }, queryParamsHandling: 'merge', fragment: 'casa' });
  }

  protected toggleSound(): void {
    this.sounding.update((on) => !on);
    if (this.sounding()) this.sound.start();
    else this.sound.stop();
  }

  private announce(text: string, tune: 'horn' | 'bell'): void {
    this.news.set(text);
    this.sound.play(tune);
  }
}
