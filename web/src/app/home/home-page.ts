import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { LiveVillage, publicSource } from '../core/live-village';
import { VillageBoard } from '../village/village-board';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, VillageBoard],
  providers: [LiveVillage],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  readonly casa = input<string>();

  protected readonly user = inject(Auth).user;

  constructor() {
    inject(LiveVillage).source.set(publicSource('demo'));
  }
}
