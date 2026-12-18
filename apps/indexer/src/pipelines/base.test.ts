import { expect, test } from 'bun:test';
import { Pipeline } from './base';

const silent = { child: () => silent, info() {}, warn() {}, debug() {}, error() {} } as never;

class SixHourly extends Pipeline {
  readonly name = 'six-hourly';
  readonly intervalMs = 6 * 3_600_000;
  constructor(private readonly ageMs: number) {
    super({ db: undefined as never, logger: silent });
  }
  protected override async snapshotAgeMs(): Promise<number> {
    return this.ageMs;
  }
  async poll(): Promise<void> {
    if (await this.notDue('x', this.intervalMs - 60_000)) return;
  }
}

test('a skipped cycle wakes when its snapshot becomes due, not a whole interval later', async () => {
  const p = new SixHourly(5 * 3_600_000); // five hours old: due in about an hour
  await p.poll();
  expect(p.nextDelayMs()).toBe(3_600_000 - 60_000 + 30_000);
  // Consumed: the cycle after that uses the interval.
  expect(p.nextDelayMs()).toBe(6 * 3_600_000);
});

test('a cycle that ran waits the interval', async () => {
  const p = new SixHourly(7 * 3_600_000);
  await p.poll();
  expect(p.nextDelayMs()).toBe(6 * 3_600_000);
});
