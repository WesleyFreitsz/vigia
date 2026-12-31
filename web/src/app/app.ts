import { ChangeDetectionStrategy, Component, inject, type OnDestroy } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { Auth } from './core/auth';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnDestroy {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly destroy$ = new Subject<void>();

  protected readonly user = this.auth.user;

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected signOut(): void {
    this.auth
      .signOut()
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => void this.router.navigateByUrl('/'));
  }
}
