/**
 * Second-order damped harmonic oscillator for tactile, interruptible UI & canvas physics.
 */
export class Spring1D {
  public value: number;
  public target: number;
  public velocity = 0;
  public stiffness: number;
  public damping: number;

  constructor(initial: number, stiffness = 210, damping = 20) {
    this.value = initial;
    this.target = initial;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  public snap(v: number): void {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  public impulse(deltaV: number): void {
    this.velocity += deltaV;
  }

  public step(dt: number): boolean {
    const clampedDt = Math.min(dt, 0.033);
    // Semi-implicit Euler in 2 substeps for rock-solid stability even at high stiffness
    const subDt = clampedDt * 0.5;
    for (let i = 0; i < 2; i++) {
      const disp = this.value - this.target;
      const force = -this.stiffness * disp - this.damping * this.velocity;
      this.velocity += force * subDt;
      this.value += this.velocity * subDt;
    }

    const settled =
      Math.abs(this.value - this.target) < 0.0008 && Math.abs(this.velocity) < 0.002;
    if (settled) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

/**
 * Shortest signed angular delta in [-180, 180] degrees from a to b.
 */
export function shortestAngleDelta(a: number, b: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  if (diff === -180) diff = 180;
  return diff;
}

export function wrapAngle360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Tracks pointer angular history to launch natural physical inertia spins
 * when the user flicks/throws the Soft Side orbital handle.
 */
export class AngularThrowTracker {
  private samples: Array<{ angle: number; time: number }> = [];

  public reset(angle: number, time: number): void {
    this.samples = [{ angle, time }];
  }

  public push(angle: number, time: number): void {
    this.samples.push({ angle, time });
    // Keep only recent 95ms window for crisp flick responsiveness
    const cutoff = time - 95;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
  }

  /** Returns angular velocity in degrees per second, clamped safely. */
  public getVelocity(now: number): number {
    if (this.samples.length < 2) return 0;
    const latest = this.samples[this.samples.length - 1];
    if (now - latest.time > 85) return 0;

    let totalDelta = 0;
    for (let i = 1; i < this.samples.length; i++) {
      totalDelta += shortestAngleDelta(this.samples[i - 1].angle, this.samples[i].angle);
    }
    const elapsedSec = (latest.time - this.samples[0].time) / 1000;
    if (elapsedSec < 0.008) return 0;
    const rawVel = totalDelta / elapsedSec;
    return Math.max(-1100, Math.min(1100, rawVel));
  }
}
