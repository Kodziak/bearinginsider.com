import { Pipeline } from './base';

/** TODO: Underlying-asset Transfer logs in/out of tracked addresses (hop 0, auto hop 1, curated hop 2+). INDEXING.md §3b. */
export class AssetFlowsPipeline extends Pipeline {
  readonly name = 'asset-flows';
  readonly intervalMs = 60 * 60_000;
  override readonly enabled = false;

  async poll(): Promise<void> {}
}
