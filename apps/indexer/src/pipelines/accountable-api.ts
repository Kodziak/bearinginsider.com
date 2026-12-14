import { accountableListSchema } from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { Pipeline } from './base';
import { JSON_HEADERS } from '../http';

const URL = 'https://yield.accountable.capital/api/loan';
const HOUR = 3_600_000;

/**
 * Hourly snapshot of the Accountable public API. Forward-only: these fields have
 * no history anywhere else, so the raw payload is stored as received.
 * One request per run, with backoff, because the endpoint 503s on bursts.
 */
export class AccountableApiPipeline extends Pipeline {
  readonly name = 'accountable-api';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs('accountable')) < HOUR - 60_000) return;

    let res: Response | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      res = await fetch(URL, { headers: JSON_HEADERS });
      if (res.status !== 503) break;
      await Bun.sleep(2 ** attempt * 5_000);
    }
    if (!res?.ok) throw new Error(`accountable api ${res?.status}`);

    const payload: unknown = await res.json();
    await this.db
      .insert(apiSnapshots)
      .values({ source: 'accountable', status: res.status, payload });

    const parsed = accountableListSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn(
        { pipeline: this.name, issues: parsed.error.issues.slice(0, 5) },
        'accountable payload drifted from schema (raw snapshot kept)',
      );
    } else {
      this.logger.info(
        { pipeline: this.name, vaults: parsed.data.items.length },
        'snapshot stored',
      );
    }
  }
}
