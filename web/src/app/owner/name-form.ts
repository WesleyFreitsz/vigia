import { ChangeDetectionStrategy, Component, input, linkedSignal, output } from '@angular/core';
import { form, FormField, maxLength, required } from '@angular/forms/signals';

@Component({
  selector: 'app-name-form',
  imports: [FormField],
  template: `
    <form (submit)="send($event)">
      <div class="field">
        <label [for]="fieldId()">{{ label() }}</label>
        <input [id]="fieldId()" autocomplete="off" [formField]="fields.name" />
      </div>
      <button class="button" [disabled]="busy()">{{ action() }}</button>
    </form>
  `,
  styles: `
    form {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: end;
      gap: 0.75rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NameForm {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly action = input.required<string>();
  readonly initial = input('');
  readonly busy = input(false);
  readonly named = output<string>();

  protected readonly draft = linkedSignal(() => ({ name: this.initial() }));
  protected readonly fields = form(this.draft, (path) => {
    required(path.name);
    maxLength(path.name, 40);
  });

  protected send(event: Event): void {
    event.preventDefault();
    this.named.emit(this.draft().name);
  }
}
