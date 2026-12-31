import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import { computed, effect, inject, Injectable, type OnDestroy, signal, untracked } from '@angular/core';
import {
  catchError,
  concat,
  EMPTY,
  exhaustMap,
  filter,
  ignoreElements,
  map,
  merge,
  Observable,
  of,
  Subject,
  takeUntil,
  timer,
} from 'rxjs';
import type { LiveEvent, Village } from './models';

const ASK_EVERY_MS = 4000;

export interface Source {
  village: string;
  details: string;
}

export const publicSource = (slug: string): Source => {
  const base = `/api/public/${encodeURIComponent(slug)}`;
  return { village: base, details: base };
};

export const ownSource = (id: string): Source => ({ village: `/api/villages/${id}`, details: '/api' });

type Signal =
  | { type: 'open' }
  | { type: 'lost' }
  | { type: 'check'; event: LiveEvent }
  | { type: 'village'; village: Village };

const listen = (url: string) =>
  new Observable<Signal>((subscriber) => {
    const source = new EventSource(url);
    source.onopen = () => subscriber.next({ type: 'open' });
    source.onmessage = ({ data }: MessageEvent<string>) =>
      subscriber.next({ type: 'check', event: JSON.parse(data) as LiveEvent });
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) subscriber.complete();
      else subscriber.next({ type: 'lost' });
    };
    return () => source.close();
  });

@Injectable()
export class LiveVillage implements OnDestroy {
  readonly source = signal<Source | undefined>(undefined);
  readonly village = httpResource<Village>(() => this.source()?.village);
  readonly connected = signal(true);

  private readonly http = inject(HttpClient);
  private readonly loaded = computed(() => this.village.hasValue());
  private readonly destroy$ = new Subject<void>();

  constructor() {
    effect((onCleanup) => {
      const url = this.source()?.village;
      if (!url || !this.loaded()) return;
      const left$ = new Subject<void>();
      onCleanup(() => left$.next());
      untracked(() => this.follow(url, left$));
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private follow(url: string, left$: Observable<void>): void {
    this.connected.set(true);
    concat(listen(`${url}/events`), this.ask(url))
      .pipe(takeUntil(left$), takeUntil(this.destroy$))
      .subscribe((signal) => {
        if (signal.type === 'check') return this.apply(signal.event);
        if (signal.type === 'village') {
          this.connected.set(true);
          return this.village.set(signal.village);
        }
        const returned = signal.type === 'open' && !this.connected();
        this.connected.set(signal.type === 'open');
        if (returned) this.village.reload();
      });
  }

  private ask(url: string): Observable<Signal> {
    const turns = (delay: number) => timer(delay, ASK_EVERY_MS).pipe(filter(() => !document.hidden));
    return merge(
      turns(0).pipe(
        exhaustMap(() => this.http.post('/api/beat', null).pipe(catchError(() => EMPTY))),
        ignoreElements(),
      ),
      turns(ASK_EVERY_MS / 4).pipe(
        exhaustMap(() =>
          this.http.get<Village>(url).pipe(
            map((village): Signal => ({ type: 'village', village })),
            catchError((error: unknown) => {
              const refused = error instanceof HttpErrorResponse && [401, 404].includes(error.status);
              if (refused) this.village.reload();
              return of<Signal>({ type: 'lost' });
            }),
          ),
        ),
      ),
    );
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
