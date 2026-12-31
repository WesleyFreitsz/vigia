const VISIT_SECONDS = 1.3;
const ALTERNATE_SECONDS = 4;
const MAX_WAITING = 4;

export interface Aim {
  plot: number | null;
  alarm: boolean;
}

export class BeamDirector {
  private waiting: number[] = [];
  private visitUntil = 0;
  private dark: number[] = [];
  private focused: number | null = null;

  visit(plot: number): void {
    if (this.waiting.includes(plot)) return;
    this.waiting = [...this.waiting, plot].slice(-MAX_WAITING);
  }

  setDark(plots: number[]): void {
    this.dark = plots;
  }

  focus(plot: number | null): void {
    this.focused = plot;
  }

  aim(time: number): Aim {
    if (this.focused !== null) return { plot: this.focused, alarm: this.dark.includes(this.focused) };
    if (this.dark.length > 0) {
      this.waiting = [];
      return { plot: this.dark[Math.floor(time / ALTERNATE_SECONDS) % this.dark.length], alarm: true };
    }
    if (this.waiting.length === 0) return { plot: null, alarm: false };
    if (this.visitUntil === 0) this.visitUntil = time + VISIT_SECONDS;
    if (time < this.visitUntil) return { plot: this.waiting[0], alarm: false };
    this.waiting.shift();
    this.visitUntil = 0;
    return this.aim(time);
  }
}
