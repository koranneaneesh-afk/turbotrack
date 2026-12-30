import { TUNING } from "../config/tuning";
import { clamp, lerp, moveToward, smoothstep } from "../core/math";

const STEER = TUNING.steering;

export type GameAction =
  | "reset"
  | "toggleMode"
  | "toggleAbs"
  | "toggleTc"
  | "toggleEsc"
  | "toggleTelemetry"
  | "toggleWorld"
  | "togglePause"
  | "cycleLighting"
  | "toggleSurface"
  | "toggleGarage"
  | "garagePrev"
  | "garageNext";

export interface InputFrame {
  throttle: number;
  brake: number;
  steer: number;
  clutchPedal: number;
  handbrake: number;
  shiftUp: boolean;
  shiftDown: boolean;
  horn: boolean;
}

const KEY_THROTTLE_UP = ["KeyW", "ArrowUp"];
const KEY_BRAKE = ["KeyS", "ArrowDown"];
const KEY_LEFT = ["KeyA", "ArrowLeft"];
const KEY_RIGHT = ["KeyD", "ArrowRight"];
const KEY_HANDBRAKE = ["Space"];
const KEY_CLUTCH = ["ShiftLeft", "ShiftRight"];
const KEY_SHIFT_UP = ["KeyE"];
const KEY_SHIFT_DOWN = ["KeyQ"];

const KEY_HORN = ["KeyH"];

const GAME_KEYS = new Set([
  ...KEY_THROTTLE_UP,
  ...KEY_BRAKE,
  ...KEY_LEFT,
  ...KEY_RIGHT,
  ...KEY_HANDBRAKE,
  ...KEY_CLUTCH,
  ...KEY_SHIFT_UP,
  ...KEY_SHIFT_DOWN,
  ...KEY_HORN,
  "KeyM",
  "Digit1",
  "Digit2",
  "Digit3",
  "KeyF",
  "KeyR",
  "Tab",
  "KeyP",
  "Escape",
  "KeyL",
  "KeyK",
  "KeyG",
  "BracketLeft",
  "BracketRight",
]);

/**
 * Keyboard + gamepad input.
 *
 * Keyboard steering is ramped and rate-limited so digital keys feel like a
 * wheel rather than a switch. The ramp is speed-sensitive: full lock builds
 * quickly at low speed and slowly at highway speed (like the steering rack in
 * a Horizon-style handling model), while releasing or flicking to opposite
 * lock is quick and drift mode opens the rate right up. Gamepad sticks get a
 * deadzone + response curve. Key state is read edge-triggered for one-shot
 * actions.
 */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pendingActions: GameAction[] = [];
  private keyboardSteer = 0;
  private gamepadIndex: number | null = null;
  private attached = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) {
      if (GAME_KEYS.has(event.code)) event.preventDefault();
      return;
    }
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    this.keys.add(event.code);
    switch (event.code) {
      case "KeyR":
        this.pendingActions.push("reset");
        break;
      case "KeyM":
        this.pendingActions.push("toggleMode");
        break;
      case "Digit1":
        this.pendingActions.push("toggleAbs");
        break;
      case "Digit2":
        this.pendingActions.push("toggleTc");
        break;
      case "Digit3":
        this.pendingActions.push("toggleEsc");
        break;
      case "KeyF":
        this.pendingActions.push("toggleTelemetry");
        break;
      case "Tab":
        this.pendingActions.push("toggleWorld");
        break;
      case "KeyP":
      case "Escape":
        this.pendingActions.push("togglePause");
        break;
      case "KeyL":
        this.pendingActions.push("cycleLighting");
        break;
      case "KeyK":
        this.pendingActions.push("toggleSurface");
        break;
      case "KeyG":
        this.pendingActions.push("toggleGarage");
        break;
      case "BracketLeft":
        this.pendingActions.push("garagePrev");
        break;
      case "BracketRight":
        this.pendingActions.push("garageNext");
        break;
      default:
        break;
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.keyboardSteer = 0;
  };

  attach(target: Window = window): void {
    if (this.attached) return;
    this.attached = true;
    target.addEventListener("keydown", this.onKeyDown, { passive: false });
    target.addEventListener("keyup", this.onKeyUp);
    target.addEventListener("blur", this.onBlur);
  }

  detach(target: Window = window): void {
    if (!this.attached) return;
    this.attached = false;
    target.removeEventListener("keydown", this.onKeyDown);
    target.removeEventListener("keyup", this.onKeyUp);
    target.removeEventListener("blur", this.onBlur);
  }

  /** One-shot actions collected since the previous call (cleared on read). */
  consumeActions(): GameAction[] {
    if (this.pendingActions.length === 0) return [];
    return this.pendingActions.splice(0, this.pendingActions.length);
  }

  private anyKey(codes: readonly string[]): boolean {
    for (const code of codes) if (this.keys.has(code)) return true;
    return false;
  }

  private readGamepad(): { throttle: number; brake: number; steer: number; handbrake: number; shiftUp: boolean; shiftDown: boolean; reset: boolean } | null {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
    const pads = navigator.getGamepads();
    if (this.gamepadIndex !== null) {
      const cached = pads[this.gamepadIndex];
      if (!cached || !cached.connected) this.gamepadIndex = null;
    }
    if (this.gamepadIndex === null) {
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (pad && pad.connected) {
          this.gamepadIndex = i;
          break;
        }
      }
    }
    if (this.gamepadIndex === null) return null;
    const pad = pads[this.gamepadIndex];
    if (!pad) return null;
    const deadzone = TUNING.steering.gamepadDeadzone;
    const rawSteer = pad.axes[0] ?? 0;
    const magnitude = Math.max(0, (Math.abs(rawSteer) - deadzone) / (1 - deadzone));
    const shaped = Math.pow(magnitude, TUNING.steering.gamepadExponent) * Math.sign(rawSteer);
    const button = (index: number): boolean => (pad.buttons[index]?.pressed ?? false) || (pad.buttons[index]?.value ?? 0) > 0.5;
    const trigger = (index: number): number => pad.buttons[index]?.value ?? 0;
    return {
      throttle: trigger(7),
      brake: trigger(6),
      steer: shaped,
      handbrake: button(0) ? 1 : 0,
      shiftUp: button(5),
      shiftDown: button(4),
      reset: button(3) || button(9),
    };
  }

  /**
   * Reads the current control frame. `dt` drives keyboard steering ramping,
   * `forwardSpeed` (m/s) and `driftBlend` (0..1 from the steering controller)
   * shape how quickly held keys build steering lock.
   * Positive steer = left (matching physics and left stick convention).
   */
  poll(dt: number, forwardSpeed = 0, driftBlend = 0): InputFrame {
    const speedT = smoothstep(STEER.lowSpeedLimit, STEER.highSpeedRef, Math.abs(forwardSpeed));
    const gripRamp = lerp(STEER.keyboardRampRate, STEER.keyboardRampRateHigh, speedT);
    const rampRate = lerp(gripRamp, STEER.keyboardDriftRampRate, clamp(driftBlend, 0, 1));
    const returnRate = STEER.keyboardReturnRate;
    const left = this.anyKey(KEY_LEFT);
    const right = this.anyKey(KEY_RIGHT);
    const keyboardTarget = (left ? 1 : 0) - (right ? 1 : 0);
    if (keyboardTarget === 0) {
      const centered = moveToward(this.keyboardSteer, 0, returnRate * dt);
      // Snap to zero near centre so the car tracks straight.
      this.keyboardSteer = Math.abs(centered) < 0.01 ? 0 : centered;
    } else {
      const reversed = Math.sign(keyboardTarget) !== Math.sign(this.keyboardSteer) && this.keyboardSteer !== 0;
      this.keyboardSteer = moveToward(this.keyboardSteer, keyboardTarget, (reversed ? returnRate : rampRate) * dt);
    }

    const keyboardThrottle = this.anyKey(KEY_THROTTLE_UP) ? 1 : 0;
    const keyboardBrake = this.anyKey(KEY_BRAKE) ? 1 : 0;
    const keyboardHandbrake = this.anyKey(KEY_HANDBRAKE) ? 1 : 0;
    const keyboardClutch = this.anyKey(KEY_CLUTCH) ? 1 : 0;
    const keyboardShiftUp = this.anyKey(KEY_SHIFT_UP);
    const keyboardShiftDown = this.anyKey(KEY_SHIFT_DOWN);

    const pad = this.readGamepad();
    if (pad?.reset) this.pendingActions.push("reset");

    const steer = pad && Math.abs(pad.steer) > Math.abs(this.keyboardSteer) ? pad.steer : this.keyboardSteer;
    return {
      throttle: clamp(Math.max(keyboardThrottle, pad?.throttle ?? 0), 0, 1),
      brake: clamp(Math.max(keyboardBrake, pad?.brake ?? 0), 0, 1),
      steer: clamp(steer, -1, 1),
      clutchPedal: keyboardClutch,
      handbrake: clamp(Math.max(keyboardHandbrake, pad?.handbrake ?? 0), 0, 1),
      shiftUp: keyboardShiftUp || (pad?.shiftUp ?? false),
      shiftDown: keyboardShiftDown || (pad?.shiftDown ?? false),
      horn: this.anyKey(KEY_HORN),
    };
  }

  /** Whether telemetry is toggled on by keyboard is handled by the game via actions. */
  clearKeys(): void {
    this.keys.clear();
    this.keyboardSteer = 0;
  }
}
