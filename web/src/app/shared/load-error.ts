import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorMessage } from '../core/error-message';

@Component({
  selector: 'app-load-error',
  imports: [RouterLink],
  template: `
    <div role="alert">
      <p>{{ message() }}</p>
      @switch (status()) {
        @case (401) {
          <a class="button" routerLink="/entrar">Entrar</a>
        }
        @case (404) {
          <a class="button" routerLink="/">Ver a demonstração</a>
        }
        @default {
          <button class="button" type="button" (click)="retry.emit()">Tentar de novo</button>
        }
      }
    </div>
  `,
  styles: `
    div {
      display: grid;
      justify-items: start;
      gap: 1rem;
      padding: 1.25rem;
      font-size: 1.125rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadError {
  readonly error = input.required<unknown>();
  readonly retry = output();

  protected readonly message = computed(() => errorMessage(this.error()));
  protected readonly status = computed(() => {
    const error = this.error();
    return error instanceof HttpErrorResponse ? error.status : 0;
  });
}
