import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { LiveVillage, publicSource } from '../core/live-village';
import { VillageBoard } from '../village/village-board';

@Component({
  selector: 'app-public-page',
  imports: [VillageBoard],
  providers: [LiveVillage],
  template: `
    <app-village-board listTitle="Casas" [selected]="casa()">
      <h1 headline>{{ heading() }}</h1>
    </app-village-board>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }

    h1 {
      min-height: 1.1em;
      font-size: clamp(2.25rem, 1.4rem + 3vw, 3.5rem);
      text-shadow: 0 3px 0 rgb(0 24 34 / 60%);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicPage {
  readonly slug = input.required<string>();
  readonly casa = input<string>();

  private readonly live = inject(LiveVillage);
  protected readonly heading = computed(() => {
    if (this.live.village.hasValue()) return this.live.village.value().name;
    return this.live.village.error() ? 'Farol apagado' : '';
  });

  constructor() {
    const title = inject(Title);
    effect(() => this.live.source.set(publicSource(this.slug())));
    effect(() => {
      if (this.live.village.hasValue()) title.setTitle(`${this.heading()} | Vigia`);
    });
  }
}
