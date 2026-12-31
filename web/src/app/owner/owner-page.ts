import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  type OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { type Observable, Subject, takeUntil } from 'rxjs';
import { errorMessage } from '../core/error-message';
import { LiveVillage, ownSource } from '../core/live-village';
import type { Site, Village, VillageSummary } from '../core/models';
import { Lookout } from '../scene/lookout';
import { ConfirmDialog } from '../shared/confirm-dialog';
import { LoadError } from '../shared/load-error';
import { VillageBoard } from '../village/village-board';
import { NameForm } from './name-form';
import { SiteForm } from './site-form';
import { VillageApi } from './village-api';
import { VillageSettings } from './village-settings';

@Component({
  selector: 'app-owner-page',
  imports: [ConfirmDialog, LoadError, Lookout, NameForm, RouterLink, SiteForm, VillageBoard, VillageSettings],
  providers: [LiveVillage],
  templateUrl: './owner-page.html',
  styleUrl: './owner-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OwnerPage implements OnDestroy {
  readonly id = input<string>();
  readonly casa = input<string>();

  protected readonly villages = httpResource<VillageSummary[]>(() => '/api/villages');
  protected readonly list = computed(() => (this.villages.hasValue() ? this.villages.value() : []));
  protected readonly currentId = computed(() => this.id() ?? this.list()[0]?.id);
  protected readonly stranded = computed(
    () => !this.currentId() && (this.villages.hasValue() || this.villages.error() !== undefined),
  );
  protected readonly current = computed(() => {
    const { village } = this.live;
    return village.hasValue() ? village.value() : undefined;
  });
  protected readonly failure = signal('');

  private readonly live = inject(LiveVillage);
  private readonly api = inject(VillageApi);
  private readonly router = inject(Router);
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly destroy$ = new Subject<void>();

  constructor() {
    effect(() => {
      const id = this.currentId();
      this.live.source.set(id ? ownSource(id) : undefined);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected refresh(): void {
    this.live.village.reload();
    this.villages.reload();
  }

  protected showSite(casa: string): void {
    this.live.village.reload();
    void this.router.navigate([], { queryParams: { casa }, queryParamsHandling: 'merge', fragment: 'casa' });
  }

  protected showVillage(id: string): void {
    this.villages.reload();
    void this.router.navigate(['/vila', id]);
  }

  protected createVillage(name: string): void {
    this.run(this.api.createVillage(name), ({ id }) => this.showVillage(id));
  }

  protected askSiteRemoval({ id, name }: Site): void {
    this.confirm().ask({
      title: `Excluir ${name}?`,
      consequence: 'A casa sai da vila junto com o histórico e as quedas dela. Não dá para desfazer.',
      action: 'Excluir site',
      confirmed: () =>
        this.run(this.api.deleteSite(id), () => {
          this.live.village.reload();
          void this.router.navigate([], { queryParams: {} });
        }),
    });
  }

  protected askVillageRemoval({ id, name }: Village): void {
    this.confirm().ask({
      title: `Excluir ${name}?`,
      consequence:
        'Todos os sites, o histórico e a página pública desta vila são apagados. Não dá para desfazer.',
      action: 'Excluir vila',
      confirmed: () =>
        this.run(this.api.deleteVillage(id), () => {
          this.villages.update((list) => list?.filter((village) => village.id !== id));
          void this.router.navigate(['/vila']);
        }),
    });
  }

  private run<T>(request: Observable<T>, done: (result: T) => void): void {
    this.failure.set('');
    request.pipe(takeUntil(this.destroy$)).subscribe({
      next: done,
      error: (error: unknown) => this.failure.set(errorMessage(error)),
    });
  }
}
