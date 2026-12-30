import { TUNING } from "../config/tuning";
import { clamp, RAD_TO_DEG } from "../core/math";
import type { AssistToggles, DriveMode } from "../physics/types";
import type { ScoreSnapshot } from "../scoring/scoreSystem";

/** Mutable per-wheel telemetry record; the game refills it in place each frame. */
export interface WheelTelemetry {
  readonly label: string;
  fz: number;
  fx: number;
  fy: number;
  slipRatio: number;
  slipAngleDeg: number;
}

export interface TelemetrySnapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly physicsSteps: number;
  readonly speedKmh: number;
  readonly speedMps: number;
  readonly rpm: number;
  readonly redlineRpm: number;
  readonly gearLabel: string;
  readonly mode: DriveMode;
  readonly clutch: number;
  readonly throttle: number;
  readonly brake: number;
  readonly steerInput: number;
  readonly steerAngleDeg: number;
  readonly assists: AssistToggles;
  readonly tcCut: number;
  readonly escCut: number;
  readonly drifting: boolean;
  readonly handbrake: number;
  readonly latAccel: number;
  readonly longAccel: number;
  readonly yawRate: number;
  readonly sideslipRad: number;
  readonly heave: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly x: number;
  readonly z: number;
  readonly headingRad: number;
  readonly wheels: readonly WheelTelemetry[];
  readonly worldMode?: string;
  readonly roadS?: number;
}

const TACH_CIRCUMFERENCE = 2 * Math.PI * 86;
const WHEEL_COLUMNS = ["FZ kN", "FX kN", "FY kN", "SLIP", "α°"] as const;
const WHEEL_LABELS = ["FL", "FR", "RL", "RR"] as const;

/**
 * DOM HUD and debug telemetry overlay. Writes are throttled (HUD ~30 Hz,
 * telemetry at TUNING.debug.telemetryHz) and cached so unchanged values never
 * touch the DOM.
 */
export class DebugOverlay {
  private readonly root: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly gearValue: HTMLElement;
  private readonly rpmValue: HTMLElement;
  private readonly tachFill: SVGCircleElement;
  private readonly chipMode: HTMLElement;
  private readonly chipTc: HTMLElement;
  private readonly chipAbs: HTMLElement;
  private readonly chipEsc: HTMLElement;
  private readonly telemetry: HTMLElement;
  private readonly telemetryGrid: HTMLElement;
  private readonly telemetryWheels: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly scoreValue: HTMLElement;
  private readonly scoreMulti: HTMLElement;
  private readonly scoreBest: HTMLElement;
  private readonly comboFill: HTMLElement;
  private readonly scoreNearMiss: HTMLElement;
  private readonly scoreCrashes: HTMLElement;
  private readonly scoreEvent: HTMLElement;
  private readonly pauseOverlay: HTMLElement;

  private readonly rowValues = new Map<string, HTMLElement>();
  private readonly wheelSlipCells: HTMLElement[] = [];
  private readonly wheelCells: HTMLElement[][] = [];

  private readonly textCache = new Map<string, string>();
  private telemetryVisible: boolean;
  private lastHudUpdate = -1;
  private lastTelemetryUpdate = -1;
  private lastTachOffset = -1;
  private toastTimer: number | null = null;

  constructor(doc: Document = document) {
    const get = <T extends HTMLElement>(id: string, ctor: new () => T): T => {
      const element = doc.getElementById(id);
      if (!(element instanceof ctor)) throw new Error(`Missing HUD element #${id}`);
      return element;
    };
    const root = get("hud", HTMLElement);
    this.root = root;
    this.speedValue = get("speed-value", HTMLElement);
    this.gearValue = get("gear-value", HTMLElement);
    this.rpmValue = get("rpm-value", HTMLElement);
    const tach = doc.getElementById("tach-fill");
    if (!(tach instanceof SVGCircleElement)) throw new Error("Missing HUD element #tach-fill");
    this.tachFill = tach;
    this.chipMode = get("chip-mode", HTMLElement);
    this.chipTc = get("chip-tc", HTMLElement);
    this.chipAbs = get("chip-abs", HTMLElement);
    this.chipEsc = get("chip-esc", HTMLElement);
    this.telemetry = get("telemetry", HTMLElement);
    this.telemetryGrid = get("telemetry-grid", HTMLElement);
    this.telemetryWheels = get("telemetry-wheels", HTMLElement);
    this.toast = get("toast", HTMLElement);
    this.scoreValue = get("score-value", HTMLElement);
    this.scoreMulti = get("score-multi", HTMLElement);
    this.scoreBest = get("score-best", HTMLElement);
    this.comboFill = get("combo-fill", HTMLElement);
    this.scoreNearMiss = get("score-nearmiss", HTMLElement);
    this.scoreCrashes = get("score-crashes", HTMLElement);
    this.scoreEvent = get("score-event", HTMLElement);
    this.pauseOverlay = get("pause-overlay", HTMLElement);

    this.telemetryVisible = TUNING.debug.showTelemetryOnStart;
    this.telemetry.classList.toggle("is-hidden", !this.telemetryVisible);
    this.telemetry.setAttribute("aria-hidden", String(!this.telemetryVisible));

    this.buildTelemetryRows(doc);
    this.buildWheelTable(doc);
  }

  private addRow(doc: Document, key: string, label: string, valueId: string, wide = false): void {
    const row = doc.createElement("div");
    row.className = wide ? "t-row wide" : "t-row";
    const keyEl = doc.createElement("span");
    keyEl.className = "t-key";
    keyEl.textContent = label;
    const valEl = doc.createElement("span");
    valEl.className = "t-val";
    valEl.id = valueId;
    row.append(keyEl, valEl);
    this.telemetryGrid.append(row);
    this.rowValues.set(key, valEl);
  }

  private buildTelemetryRows(doc: Document): void {
    this.telemetryGrid.replaceChildren();
    this.addRow(doc, "fps", "FPS", "t-fps");
    this.addRow(doc, "render", "RENDER", "t-render");
    this.addRow(doc, "physics", "PHYSICS", "t-physics");
    this.addRow(doc, "steps", "STEPS", "t-steps");
    this.addRow(doc, "speed", "SPEED", "t-speed", true);
    this.addRow(doc, "engine", "ENGINE", "t-engine", true);
    this.addRow(doc, "input", "INPUT", "t-input");
    this.addRow(doc, "steer", "STEER", "t-steer");
    this.addRow(doc, "assists", "ASSISTS", "t-assists", true);
    this.addRow(doc, "drift", "DRIFT", "t-drift", true);
    this.addRow(doc, "accel", "ACCEL", "t-accel");
    this.addRow(doc, "yaw", "YAW / BETA", "t-yaw");
    this.addRow(doc, "suspension", "SUSPENSION", "t-suspension", true);
    this.addRow(doc, "position", "POSITION", "t-position", true);
    this.addRow(doc, "world", "WORLD", "t-world", true);
  }

  private buildWheelTable(doc: Document): void {
    this.telemetryWheels.replaceChildren();
    const header = doc.createElement("span");
    header.className = "wh";
    header.textContent = "WHEEL";
    this.telemetryWheels.append(header);
    for (const column of WHEEL_COLUMNS) {
      const cell = doc.createElement("span");
      cell.className = "wh";
      cell.textContent = column;
      this.telemetryWheels.append(cell);
    }
    for (const label of WHEEL_LABELS) {
      const labelEl = doc.createElement("span");
      labelEl.className = "wl";
      labelEl.textContent = label;
      this.telemetryWheels.append(labelEl);
      const cells: HTMLElement[] = [];
      for (let c = 0; c < WHEEL_COLUMNS.length; c++) {
        const cell = doc.createElement("span");
        cell.className = "wc";
        cell.textContent = "—";
        this.telemetryWheels.append(cell);
        cells.push(cell);
        if (c === 3) this.wheelSlipCells.push(cell);
      }
      this.wheelCells.push(cells);
    }
  }

  private setText(id: string, value: string, element?: HTMLElement): void {
    const previous = this.textCache.get(id);
    if (previous === value) return;
    this.textCache.set(id, value);
    (element ?? this.rowValues.get(id))!.textContent = value;
  }

  get isTelemetryVisible(): boolean {
    return this.telemetryVisible;
  }

  setTelemetryVisible(visible: boolean): void {
    this.telemetryVisible = visible;
    this.telemetry.classList.toggle("is-hidden", !visible);
    this.telemetry.setAttribute("aria-hidden", String(!visible));
  }

  toggleTelemetry(): boolean {
    this.setTelemetryVisible(!this.telemetryVisible);
    return this.telemetryVisible;
  }

  showToast(message: string, durationMs = 1500): void {
    this.toast.textContent = message;
    this.toast.classList.add("is-visible");
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove("is-visible");
      this.toastTimer = null;
    }, durationMs);
  }

  setPaused(paused: boolean): void {
    this.pauseOverlay.classList.toggle("is-visible", paused);
    this.pauseOverlay.setAttribute("aria-hidden", String(!paused));
  }

  updateScore(snapshot: ScoreSnapshot, best: number): void {
    this.setText("score-value", Math.floor(snapshot.score).toLocaleString("en-US"), this.scoreValue);
    this.setText("score-multi", `x${snapshot.multiplier.toFixed(2)}`, this.scoreMulti);
    this.setText("score-best", Math.floor(best).toLocaleString("en-US"), this.scoreBest);
    const comboPct = snapshot.comboMaxTime > 0 ? clamp(snapshot.comboTime / snapshot.comboMaxTime, 0, 1) * 100 : 0;
    const comboWidth = `${comboPct.toFixed(1)}%`;
    if (this.textCache.get("combo-fill") !== comboWidth) {
      this.textCache.set("combo-fill", comboWidth);
      this.comboFill.style.width = comboWidth;
    }
    this.setText("score-nearmiss", `NEAR MISS ${snapshot.nearMisses}`, this.scoreNearMiss);
    this.setText("score-crashes", `CRASH ${snapshot.crashes}/${snapshot.maxCrashes}`, this.scoreCrashes);

    const eventVisible = snapshot.lastEvent !== null && snapshot.lastEventAge < 1.4;
    const eventText = eventVisible ? snapshot.lastEvent! : "";
    this.setText("score-event", eventText, this.scoreEvent);
    this.scoreEvent.classList.toggle("is-visible", eventVisible);
    this.scoreEvent.classList.toggle("is-danger", eventText.includes("CRASH") || eventText.includes("CONTACT") || eventText.includes("WRECKED"));
  }

  /** Push a telemetry snapshot. `nowMs` is a monotonic timestamp in milliseconds. */
  update(snapshot: TelemetrySnapshot, nowMs: number): void {
    if (this.lastHudUpdate < 0 || nowMs - this.lastHudUpdate >= 1000 / 30) {
      this.lastHudUpdate = nowMs;
      const speed = Math.min(999, Math.round(Math.abs(snapshot.speedKmh)));
      this.setText("hud-speed", String(speed).padStart(3, "0"), this.speedValue);
      this.setText("hud-gear", snapshot.gearLabel, this.gearValue);
      this.setText("hud-rpm", Math.round(snapshot.rpm).toString(), this.rpmValue);

      const rpmFraction = clamp(snapshot.rpm / snapshot.redlineRpm, 0, 1);
      const offset = Math.round(TACH_CIRCUMFERENCE * (1 - rpmFraction) * 10) / 10;
      if (offset !== this.lastTachOffset) {
        this.lastTachOffset = offset;
        this.tachFill.style.strokeDashoffset = String(offset);
      }
      const rpmWarn = snapshot.rpm > snapshot.redlineRpm * 0.88;
      this.tachFill.style.filter = rpmWarn ? "drop-shadow(0 0 7px rgba(255,61,113,0.75))" : "";

      this.setText("chip-mode", snapshot.mode === "auto" ? "AUTO" : "MANUAL", this.chipMode);
      this.chipMode.classList.toggle("is-manual", snapshot.mode === "manual");
      this.chipTc.classList.toggle("is-on", snapshot.assists.tc);
      this.setText("chip-tc", "TC", this.chipTc);
      this.chipAbs.classList.toggle("is-on", snapshot.assists.abs);
      this.chipEsc.classList.toggle("is-on", snapshot.assists.esc);
    }

    const telemetryInterval = 1000 / TUNING.debug.telemetryHz;
    if (this.lastTelemetryUpdate >= 0 && nowMs - this.lastTelemetryUpdate < telemetryInterval) return;
    this.lastTelemetryUpdate = nowMs;

    const s = snapshot;
    this.setText("fps", `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms`);
    this.setText("render", `${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(1)}k tris`);
    this.setText("physics", "240 Hz fixed · 4-whl");
    this.setText("steps", `${s.physicsSteps} / frame`);
    this.setText("speed", `${s.speedKmh.toFixed(1)} km/h  (${s.speedMps.toFixed(1)} m/s)`);
    const clutchLabel = s.clutch > 0.985 ? "locked" : s.clutch < 0.02 ? "open" : s.clutch.toFixed(2);
    this.setText("engine", `${s.rpm.toFixed(0)} rpm · gear ${s.gearLabel} · clutch ${clutchLabel}`);
    this.setText(
      "input",
      `thr ${Math.round(s.throttle * 100)}% · brk ${Math.round(s.brake * 100)}% · hb ${Math.round(clamp(s.handbrake, 0, 1) * 100)}%`,
    );
    this.setText("steer", `in ${s.steerInput >= 0 ? "+" : ""}${s.steerInput.toFixed(2)} · wheel ${s.steerAngleDeg.toFixed(1)}°`);
    const onOff = (flag: boolean): string => (flag ? "ON " : "OFF");
    this.setText(
      "assists",
      `TC ${onOff(s.assists.tc)} cut ${(s.tcCut * 100).toFixed(0)}% · ABS ${onOff(s.assists.abs)} · ESC ${onOff(s.assists.esc)} cut ${(s.escCut * 100).toFixed(0)}%`,
    );
    this.setText(
      "drift",
      s.drifting ? "ACTIVE · drift lock · ESC/TC standby" : "standby · grip lock · ESC/TC armed",
    );
    this.setText("accel", `lat ${s.latAccel.toFixed(2)} · long ${s.longAccel.toFixed(2)} m/s²`);
    this.setText(
      "yaw",
      `yaw ${s.yawRate >= 0 ? "+" : ""}${s.yawRate.toFixed(3)} rad/s · β ${(s.sideslipRad * RAD_TO_DEG).toFixed(1)}°`,
    );
    this.setText(
      "suspension",
      `heave ${(s.heave * 1000).toFixed(1)} mm · pitch ${(s.pitchRad * RAD_TO_DEG).toFixed(2)}° · roll ${(s.rollRad * RAD_TO_DEG).toFixed(2)}°`,
    );
    this.setText(
      "position",
      `x ${s.x.toFixed(1)} · z ${s.z.toFixed(1)} · ψ ${(s.headingRad * RAD_TO_DEG).toFixed(1)}°`,
    );
    this.setText("world", `${s.worldMode ?? "loop"} · s ${(s.roadS ?? 0).toFixed(0)} m`);

    for (let i = 0; i < 4; i++) {
      const wheel = s.wheels[i];
      const cells = this.wheelCells[i];
      if (!wheel || !cells) continue;
      this.setWheelCell(cells[0]!, (wheel.fz / 1000).toFixed(2));
      this.setWheelCell(cells[1]!, (wheel.fx / 1000).toFixed(2));
      this.setWheelCell(cells[2]!, (wheel.fy / 1000).toFixed(2));
      this.setWheelCell(cells[3]!, wheel.slipRatio.toFixed(2));
      this.setWheelCell(cells[4]!, wheel.slipAngleDeg.toFixed(1));
      const slipCell = this.wheelSlipCells[i]!;
      const absSlip = Math.abs(wheel.slipRatio);
      const hot = absSlip > 0.5;
      const warn = absSlip > 0.16;
      slipCell.classList.toggle("slip-hot", hot);
      slipCell.classList.toggle("slip", warn && !hot);
    }
  }

  private setWheelCell(cell: HTMLElement, value: string): void {
    if (cell.textContent !== value) cell.textContent = value;
  }

  /** Pause-friendly toast cancel. */
  dispose(): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.root.dataset.disposed = "true";
  }
}
