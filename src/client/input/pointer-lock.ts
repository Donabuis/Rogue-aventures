/** Refusals of a clicked request, after the pointer has been captured before, that end the attempts. */
const MAX_REFUSALS = 3;

/**
 * Decides whether the mouse looks by capturing the pointer or by dragging. Pointer lock is tried first; when the
 * browser cannot or will not grant it (sandboxed frames, some mobile browsers) the game falls back to drag-to-look
 * for the rest of the session instead of asking again on every click.
 */
export class LockPolicy {
  mode: 'lock' | 'drag';
  private pending: 'none' | 'gesture' | 'other' = 'none';
  private everGranted = false;
  private refusals = 0;

  constructor(available: boolean) {
    this.mode = available ? 'lock' : 'drag';
  }

  /** A request was just made. `fromGesture`: it came straight from a click, so the browser had no reason to object. */
  requested(fromGesture: boolean): void {
    this.pending = fromGesture ? 'gesture' : 'other';
  }

  granted(): void {
    this.pending = 'none';
    this.everGranted = true;
    this.refusals = 0;
  }

  /**
   * The browser refused. Browsers report one refusal twice (a rejected promise and an event): only the first
   * counts. `reason` is the DOMException name when there is one.
   */
  refused(reason: string | undefined): void {
    const pending = this.pending;
    this.pending = 'none';
    if (pending === 'none') return;
    if (reason === 'SecurityError' || reason === 'NotSupportedError') {
      this.mode = 'drag';
      return;
    }
    // A request made without a click (re-locking as a menu closes) may be refused for that alone.
    if (pending !== 'gesture') return;
    this.refusals++;
    if (!this.everGranted || this.refusals >= MAX_REFUSALS) this.mode = 'drag';
  }
}
