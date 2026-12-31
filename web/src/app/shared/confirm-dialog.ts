import { ChangeDetectionStrategy, Component, type ElementRef, signal, viewChild } from '@angular/core';

export interface Question {
  title: string;
  consequence: string;
  action: string;
  confirmed: () => void;
}

@Component({
  selector: 'app-confirm-dialog',
  template: `
    <dialog #dialog class="paper" aria-labelledby="confirm-title" (close)="settle(dialog.returnValue)">
      @if (question(); as asked) {
        <form method="dialog">
          <h2 id="confirm-title">{{ asked.title }}</h2>
          <p>{{ asked.consequence }}</p>
          <div class="actions">
            <button class="button plain" value="no">Cancelar</button>
            <button class="button danger" value="yes">{{ asked.action }}</button>
          </div>
        </form>
      }
    </dialog>
  `,
  styles: `
    form {
      display: grid;
      gap: 1rem;
      padding: 1.75rem 1.5rem 1.5rem;
      font-size: 1.125rem;
    }

    h2 {
      color: #17465a;
      font-size: 2rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialog {
  protected readonly question = signal<Question | undefined>(undefined);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  ask(question: Question): void {
    const dialog = this.dialog().nativeElement;
    this.question.set(question);
    dialog.returnValue = '';
    dialog.showModal();
  }

  protected settle(answer: string): void {
    if (answer === 'yes') this.question()?.confirmed();
  }
}
