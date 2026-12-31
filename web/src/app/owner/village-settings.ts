import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  type OnDestroy,
  output,
  signal,
} from '@angular/core';
import { form, FormField, maxLength, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { finalize, type Observable, Subject, takeUntil } from 'rxjs';
import { errorMessage } from '../core/error-message';
import { fullUrl } from '../core/full-url';
import type { Village } from '../core/models';
import { NameForm } from './name-form';
import { VillageApi } from './village-api';

type Drawer = 'page' | 'webhook' | 'village';

@Component({
  selector: 'app-village-settings',
  imports: [FormField, NameForm, RouterLink],
  templateUrl: './village-settings.html',
  styleUrl: './village-settings.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VillageSettings implements OnDestroy {
  readonly village = input.required<Village>();
  readonly changed = output();
  readonly created = output<string>();
  readonly remove = output();

  protected readonly address = computed(() => `${location.origin}/p/${this.village().slug}`);
  protected readonly webhook = linkedSignal(() => ({ url: this.village().webhookUrl ?? '' }));
  protected readonly fields = form(this.webhook, (path) => {
    required(path.url);
    maxLength(path.url, 500);
  });
  protected readonly secret = linkedSignal({ source: () => this.village().id, computation: () => '' });
  protected readonly copied = signal('');
  protected readonly busy = signal(false);
  protected readonly failure = signal<{ drawer: Drawer; text: string } | null>(null);

  private readonly api = inject(VillageApi);
  private readonly destroy$ = new Subject<void>();

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected publish(published: boolean): void {
    this.run('page', this.api.updateVillage(this.village().id, { published }), () => this.changed.emit());
  }

  protected rename(name: string): void {
    this.run('village', this.api.updateVillage(this.village().id, { name }), () => this.changed.emit());
  }

  protected create(name: string): void {
    this.run('village', this.api.createVillage(name), ({ id }) => this.created.emit(id));
  }

  protected saveWebhook(event: Event): void {
    event.preventDefault();
    this.run(
      'webhook',
      this.api.saveWebhook(this.village().id, fullUrl(this.webhook().url)),
      ({ secret }) => {
        this.secret.set(secret);
        this.changed.emit();
      },
    );
  }

  protected deleteWebhook(): void {
    this.run('webhook', this.api.deleteWebhook(this.village().id), () => {
      this.secret.set('');
      this.changed.emit();
    });
  }

  protected copy(text: string): void {
    navigator.clipboard.writeText(text).then(
      () => this.copied.set(text),
      () => this.copied.set(''),
    );
  }

  private run<T>(drawer: Drawer, request: Observable<T>, done: (result: T) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set(null);
    request
      .pipe(
        finalize(() => this.busy.set(false)),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: done,
        error: (error: unknown) => this.failure.set({ drawer, text: errorMessage(error) }),
      });
  }
}
