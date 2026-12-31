import type { Database } from '../db/database.js';
import { wakeDemo } from '../demo.js';
import { Scheduler } from './scheduler.js';

const BUDGET_MS = 10_000;
const REST_MS = 1000;

export class Beat {
  private running: Promise<void> | undefined;
  private restingUntil = 0;

  constructor(
    private readonly db: Database,
    private readonly scheduler = new Scheduler(db),
  ) {}

  run(): Promise<void> {
    if (Date.now() < this.restingUntil) return Promise.resolve();
    this.running ??= this.round().finally(() => {
      this.running = undefined;
      this.restingUntil = Date.now() + REST_MS;
    });
    return this.running;
  }

  private async round(): Promise<void> {
    const deadline = Date.now() + BUDGET_MS;
    await wakeDemo(this.db, new Date());
    let claimed: number;
    do {
      claimed = await this.scheduler.tick(new Date());
      await this.scheduler.settle();
    } while (claimed > 0 && Date.now() < deadline);
  }
}
