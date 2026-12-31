import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import type { Site } from '../core/models';
import type { Stage } from './stage';

export type House = Pick<Site, 'id' | 'plot' | 'name' | 'status' | 'slow' | 'lastCheckedAt'>;

@Component({
  selector: 'app-lookout',
  templateUrl: './lookout.html',
  styleUrl: './lookout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Lookout {
  readonly houses = input<House[]>([]);
  readonly selected = input<string>();
  readonly picked = output<string>();

  protected readonly stage = signal<Stage | undefined>(undefined);
  protected readonly failed = signal(false);
  protected readonly storm = computed(() => this.houses().some(({ status }) => status === 'down'));
  protected readonly hovered = signal<number | null>(null);
  protected readonly signs = computed(() =>
    this.stage()
      ? this.houses().filter(
          ({ id, plot, status }) => status === 'down' || plot === this.hovered() || id === this.selected(),
        )
      : [],
  );

  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly headline = viewChild.required<ElementRef<HTMLElement>>('headline');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly boards = viewChildren<ElementRef<HTMLElement>>('sign');
  private readonly closed = new AbortController();
  private lastChecks = new Map<string, string | null>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.closed.abort());
    effect(() => {
      const [stage, houses] = [this.stage(), this.houses()];
      if (!stage) return;
      stage.show(houses);
      for (const { id, plot, lastCheckedAt } of houses) {
        const before = this.lastChecks.get(id);
        if (before !== undefined && before !== lastCheckedAt) stage.visit(plot);
      }
      this.lastChecks = new Map(houses.map(({ id, lastCheckedAt }) => [id, lastCheckedAt]));
    });
    effect(() => {
      const selected = this.houses().find(({ id }) => id === this.selected());
      this.stage()?.focus(selected?.plot ?? null);
    });
    effect(() => {
      const stage = this.stage();
      if (stage && this.boards().length > 0) this.placeSigns(stage);
    });
    afterNextRender(() => {
      const context = this.canvas().nativeElement.getContext('webgl2', { antialias: true });
      if (!context) return this.failed.set(true);
      this.build(context).catch(() => this.failed.set(true));
    });
  }

  protected hover({ pointerType, offsetX, offsetY }: PointerEvent): void {
    if (pointerType === 'mouse') this.hovered.set(this.stage()?.pick(offsetX, offsetY) ?? null);
  }

  protected pick({ offsetX, offsetY }: MouseEvent): void {
    const plot = this.stage()?.pick(offsetX, offsetY);
    const house = this.houses().find((it) => it.plot === plot);
    if (house) this.picked.emit(house.id);
  }

  private async build(context: WebGL2RenderingContext): Promise<void> {
    const { Stage } = await import('./stage');
    const closed = this.closed.signal;
    if (closed.aborted) return;

    const canvas = this.canvas().nativeElement;
    const view = this.view().nativeElement;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stage = new Stage(canvas, context, still, () => this.placeSigns(stage));
    const frame = () => {
      const area = view.getBoundingClientRect();
      const panel = this.panel().nativeElement.getBoundingClientRect();
      const beside = panel.left > area.left + area.width / 3;
      stage.frame(
        { width: Math.round(area.width), height: Math.round(area.height) },
        {
          top: this.headline().nativeElement.getBoundingClientRect().bottom - area.top,
          right: beside ? area.right - panel.left : 0,
        },
      );
    };
    const resizing = new ResizeObserver(frame);
    const watching = new IntersectionObserver(([entry]) => stage.run(entry.isIntersecting));
    closed.addEventListener('abort', () => {
      resizing.disconnect();
      watching.disconnect();
      stage.dispose();
    });
    frame();
    for (const element of [view, this.headline().nativeElement]) resizing.observe(element);
    watching.observe(view);

    const options = { signal: closed, passive: true };
    addEventListener(
      'pointermove',
      ({ clientX, clientY }) => stage.look(clientX / innerWidth - 0.5, clientY / innerHeight - 0.5),
      options,
    );
    canvas.addEventListener('webglcontextlost', () => this.giveUp(), options);
    this.stage.set(stage);
  }

  private giveUp(): void {
    this.failed.set(true);
    this.stage.set(undefined);
  }

  private placeSigns(stage: Stage): void {
    this.boards().forEach(({ nativeElement }, index) => {
      const house = this.signs()[index];
      if (!house) return;
      const { x, y } = stage.locate(house.plot);
      nativeElement.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }
}
