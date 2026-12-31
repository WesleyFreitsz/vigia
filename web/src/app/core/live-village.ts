import { httpResource } from '@angular/common/http';
import { computed, effect, Injectable, type OnDestroy, signal, untracked } from '@angular/core';
import { Observable, retry, Subject, takeUntil } from 'rxjs';
import type { LiveEvent, Village } from './models';

const RECONNECT_MS = 5000;

export interface Source {
  village: string;
  details: string;
}

export const publicSource = (slug: string): Source => {
  const base = `/api/public/${encodeURIComponent(slug)}`;
  return { village: base, details: base };
};

export const ownSource = (id: string): Source => ({ village: `/api/villages/${id}`, details: '/api' });

type Signal = { type: 'open' } | { type: 'lost' } | { type: 'check'; event: LiveEvent };

const listen = (url: string) =>
  new Observable<Signal>((subscriber) => {
    const source = new EventSource(url);
    source.onopen = () => subscriber.next({ type: 'open' });
    source.onmessage = ({ data }: MessageEvent<string>) =>
      subscriber.next({ type: 'check', event: JSON.parse(data) as LiveEvent });
    source.onerror = () => {
      subscriber.next({ type: 'lost' });
      if (source.readyState === EventSource.CLOSED) subscriber.error(new Error('closed'));
    };
    return () => source.close();
  }).pipe(retry({ delay: RECONNECT_MS }));

@Injectable()
export class LiveVillage implements OnDestroy {
  readonly source = signal<Source | undefined>(undefined);
  readonly village = httpResource<Village>(() => this.source()?.village);
  readonly connected = signal(true);

  private readonly loaded = computed(() => this.village.hasValue());
  private readonly destroy$ = new Subject<void>();

  constructor() {
    effect((onCleanup) => {
      const url = this.source()?.village;
      if (!url || !this.loaded()) return;
      const left$ = new Subject<void>();
      onCleanup(() => left$.next());
      untracked(() => this.follow(`${url}/events`, left$));
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private follow(url: string, left$: Observable<void>): void {
    this.connected.set(true);
    listen(url)
      .pipe(takeUntil(left$), takeUntil(this.destroy$))
      .subscribe((signal) => {
        if (signal.type === 'check') return this.apply(signal.event);
        const returned = signal.type === 'open' && !this.connected();
        this.connected.set(signal.type === 'open');
        if (returned) this.village.reload();
      });
  }

  private apply({ site, incident }: LiveEvent): void {
    if (!this.village.hasValue()) return;
    const outdated = incident || this.village.isLoading();
    this.village.update((village) => ({
      ...village,
      sites: village.sites.map((known) => (known.id === site.id ? { ...known, ...site } : known)),
    }));
    if (outdated) this.village.reload();
  }
}
