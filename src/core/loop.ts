import { clamp } from "./math";

export interface FixedStepOptions {
  readonly stepSeconds: number;
  readonly maxFrameDt: number;
  readonly maxStepsPerFrame: number;
}

/**
 * Fixed-timestep accumulator with interpolation alpha.
 * The simulation always advances in exact `stepSeconds` increments.
 */
export class FixedStepLoop {
  readonly stepSeconds: number;
  private readonly maxFrameDt: number;
  private readonly maxStepsPerFrame: number;
  private accumulator = 0;
  private stepsThisFrame = 0;
  private alpha = 0;
  private simulationSeconds = 0;
  private droppedTime = 0;

  constructor(options: FixedStepOptions) {
    if (options.stepSeconds <= 0) throw new Error("stepSeconds must be positive");
    this.stepSeconds = options.stepSeconds;
    this.maxFrameDt = options.maxFrameDt;
    this.maxStepsPerFrame = Math.max(1, Math.floor(options.maxStepsPerFrame));
  }

  /**
   * Advance by `frameDt` real seconds, calling `step` for each fixed tick.
   * Returns the number of physics steps executed this frame.
   */
  advance(frameDt: number, step: () => void): number {
    const safeDt = clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, this.maxFrameDt);
    this.accumulator += safeDt;
    let steps = 0;
    while (this.accumulator + 1e-12 >= this.stepSeconds && steps < this.maxStepsPerFrame) {
      step();
      this.accumulator -= this.stepSeconds;
      this.simulationSeconds += this.stepSeconds;
      steps++;
    }
    if (this.accumulator >= this.stepSeconds) {
      // Frame cannot keep up: discard excess backlog instead of spiralling.
      this.droppedTime += this.accumulator;
      this.accumulator = 0;
    }
    this.stepsThisFrame = steps;
    this.alpha = clamp(this.accumulator / this.stepSeconds, 0, 1);
    return steps;
  }

  reset(): void {
    this.accumulator = 0;
    this.stepsThisFrame = 0;
    this.alpha = 0;
  }

  get alphaValue(): number {
    return this.alpha;
  }

  get stepsLastFrame(): number {
    return this.stepsThisFrame;
  }

  get simTime(): number {
    return this.simulationSeconds;
  }

  get droppedSeconds(): number {
    return this.droppedTime;
  }
}
