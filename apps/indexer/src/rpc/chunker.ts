/**
 * Adaptive block-range size: halves on range errors, grows back after a run of
 * successes. One instance per (chain, lane) so lanes don't fight over the size.
 */
export class AdaptiveRange {
  private streak = 0;
  size: number;

  constructor(
    readonly max: number,
    readonly min = 10,
  ) {
    this.size = max;
  }

  shrink(): void {
    this.streak = 0;
    this.size = Math.max(this.min, Math.floor(this.size / 2));
  }

  grow(): void {
    this.streak += 1;
    if (this.streak >= 10 && this.size < this.max) {
      this.size = Math.min(this.max, this.size * 2);
      this.streak = 0;
    }
  }
}
