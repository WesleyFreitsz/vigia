import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, maxLength, required } from '@angular/forms/signals';
import { finalize, map, type Observable, Subject, takeUntil } from 'rxjs';
import { errorMessage } from '../core/error-message';
import { fullUrl } from '../core/full-url';
import type { Site, SiteInput } from '../core/models';
import { VillageApi } from './village-api';

const blank = { name: '', url: '', interval: '5', expectedText: '' };

@Component({
  selector: 'app-site-form',
  imports: [FormField],
  templateUrl: './site-form.html',
  styleUrl: './site-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteForm implements OnDestroy {
  readonly villageId = input.required<string>();
  readonly saved = output<string>();

  protected readonly intervals = [
    { value: '1', label: '1 minuto' },
    { value: '5', label: '5 minutos' },
    { value: '15', label: '15 minutos' },
  ];
  protected readonly editing = signal<Site | undefined>(undefined);
  protected readonly draft = signal(blank);
  protected readonly fields = form(this.draft, (path) => {
    required(path.name);
    maxLength(path.name, 40);
    required(path.url);
    maxLength(path.url, 500);
    maxLength(path.expectedText, 200);
  });
  protected readonly moving = computed(() => {
    const site = this.editing();
    return site !== undefined && fullUrl(this.draft().url) !== site.url;
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal('');

  private readonly api = inject(VillageApi);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly destroy$ = new Subject<void>();

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  open(site?: Site): void {
    this.editing.set(site);
    this.failure.set('');
    this.draft.set(
      site
        ? {
            name: site.name,
            url: site.url ?? '',
            interval: String(site.intervalSeconds / 60),
            expectedText: site.expectedText ?? '',
          }
        : blank,
    );
    this.dialog().nativeElement.showModal();
  }

  protected send(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set('');
    this.save()
      .pipe(
        finalize(() => this.busy.set(false)),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: (id) => {
          this.dialog().nativeElement.close();
          this.saved.emit(id);
        },
        error: (error: unknown) => this.failure.set(errorMessage(error)),
      });
  }

  private save(): Observable<string> {
    const { name, url, interval, expectedText } = this.draft();
    const site = this.editing();
    const input: SiteInput = {
      name,
      url: fullUrl(url),
      intervalMinutes: Number(interval) as SiteInput['intervalMinutes'],
      expectedText,
    };
    return site
      ? this.api.updateSite(site.id, input).pipe(map(() => site.id))
      : this.api.createSite(this.villageId(), input).pipe(map(({ id }) => id));
  }
}
