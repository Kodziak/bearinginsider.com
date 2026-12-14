import type { Logger } from './logger';
import type { Pipeline } from './pipelines/base';

/** One timer per pipeline. Cadence is end-to-start, so a slow cycle never overlaps itself. */
export class Scheduler {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private running = false;

  constructor(
    private readonly pipelines: Pipeline[],
    private readonly logger: Logger,
  ) {}

  start(only?: string[]): void {
    this.running = true;
    const selected = this.pipelines.filter(
      (p) => p.enabled && (!only || only.some((o) => p.name.startsWith(o))),
    );
    this.logger.info({ pipelines: selected.map((p) => p.name) }, 'scheduler started');
    for (const p of selected) this.loop(p, 0);
  }

  private loop(p: Pipeline, delay: number): void {
    if (!this.running) return;
    this.timers.set(
      p.name,
      setTimeout(async () => {
        await p.runOnce();
        this.loop(p, p.nextDelayMs());
      }, delay),
    );
  }

  stop(): void {
    this.running = false;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.logger.info('scheduler stopped');
  }
}
