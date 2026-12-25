/** Seconds of frames that make one judgement. An average, because a screen that misses every other beat alternates between good and bad frames. */
const SPAN = 1.5;
/** slower than this on average is worth doing something about */
const SLOW = 1 / 54;
const STEP = 0.12, LEAST = 0.5;

/**
 * Draws fewer pixels when frames run long. If that does not help (battery saver holds phones at 30, or the processor is what is slow) the
 * pixels come back. A smaller picture that does help is kept for the rest of the round: trying a bigger one means stuttering to find out.
 */
export class Sharpness {
  /** share of the full resolution, 0.5..1 */
  scale = 1;
  private sum = 0; private n = 0; /** frame time before we started, and the scale then */ private base = 0; private from = 1; private stuck = false; /** frame time at which shrinking turned out not to help */ private useless = 0;
  /** `gaveUp` runs when fewer pixels made no difference */
  constructor(private gaveUp: () => void = () => {}) {}

  /** One frame of a running round took s seconds. True when the scale has changed. */
  frame(s: number): boolean {
    if (s > 0.25 || this.stuck) return false; this.sum += s; this.n++; if (this.sum < SPAN) return false; const mean = this.sum / this.n; this.sum = this.n = 0;
    if (mean < SLOW) { this.base = 0; return false; }
    if (!this.base) { this.base = mean; this.from = this.scale; if (this.useless && Math.abs(mean / this.useless - 1) < 0.1) { this.stuck = true; return false; } } // the same as last time it did not help
    if (this.from - this.scale > 0.3 && mean > this.base * 0.9) { this.scale = this.from; this.stuck = true; this.useless = mean; this.gaveUp(); return true; }
    if (this.scale <= LEAST) return false; this.scale = Math.max(LEAST, this.scale - STEP); return true;
  }
  /** A new round may be lighter: go up one step and judge again. True when the scale has changed. */
  round(): boolean { this.stuck = false; this.sum = this.n = this.base = 0; if (this.scale >= 1) return false; this.scale = Math.min(1, this.scale + STEP); return true; }
  /** The player picked another quality. */
  reset() { this.scale = 1; this.stuck = false; this.sum = this.n = this.base = this.useless = 0; }
}
