import { ChangeDetectionStrategy, Component, inject, input, type OnDestroy, signal } from '@angular/core';
import { email, form, FormField, maxLength, minLength, required } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { finalize, Subject, takeUntil } from 'rxjs';
import { Auth } from '../core/auth';
import { errorMessage } from '../core/error-message';
import { Lookout } from '../scene/lookout';

@Component({
  selector: 'app-account-page',
  imports: [FormField, Lookout, RouterLink],
  templateUrl: './account-page.html',
  styleUrl: './account-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountPage implements OnDestroy {
  readonly creating = input<boolean>();
  readonly volta = input<string>();

  protected readonly account = signal({ email: '', password: '' });
  protected readonly fields = form(this.account, (path) => {
    required(path.email);
    email(path.email);
    required(path.password);
    minLength(path.password, () => (this.creating() ? 10 : undefined));
    maxLength(path.password, 200);
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal('');

  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly destroy$ = new Subject<void>();

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected send(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set('');
    (this.creating() ? this.auth.signUp(this.account()) : this.auth.signIn(this.account()))
      .pipe(
        finalize(() => this.busy.set(false)),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: () => void this.router.navigateByUrl(this.volta() ?? '/vila', { replaceUrl: true }),
        error: (error: unknown) => this.failure.set(errorMessage(error)),
      });
  }
}
