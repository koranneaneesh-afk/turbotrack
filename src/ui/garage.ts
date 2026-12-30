import type { CarSpec } from "../vehicles/types";
import { bestScore, loadLeaderboard } from "../scoring/leaderboard";

export interface GarageTune {
  finalDrive: number;
  brakeBiasFront: number;
  gripBias: number; // -1 rear bias .. +1 front bias
  paint: string;
  paintName: string;
  wheelColor: string;
}

export interface GarageCallbacks {
  onPrev(): void;
  onNext(): void;
  onClose(): void;
  onApply(): void;
  onTuneChange(tune: GarageTune): void;
}

const PAINTS: ReadonlyArray<{ color: string; name: string }> = [
  { color: "#c9142f", name: "Crimson Vector" },
  { color: "#4f8cff", name: "Ion Blue" },
  { color: "#1f6b3a", name: "Verdant Thunder" },
  { color: "#f2f4f7", name: "Polar Apex" },
  { color: "#ffcc2f", name: "Signal Yellow" },
  { color: "#6a6f78", name: "Graphite Storm" },
  { color: "#ff6a1a", name: "Solar Flare" },
  { color: "#1c2333", name: "Midnight Steel" },
  { color: "#7a2cff", name: "Ultraviolet" },
  { color: "#ffffff", name: "Rally White" },
];

const WHEELS: ReadonlyArray<{ color: string; name: string }> = [
  { color: "#202329", name: "Graphite" },
  { color: "#d6d9df", name: "Silver" },
  { color: "#1a1a1a", name: "Black" },
  { color: "#e7c45a", name: "Gold" },
  { color: "#b8bcc4", name: "Alloy" },
  { color: "#f0f0f0", name: "White" },
];

export class GarageUI {
  readonly root: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly meta: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  private readonly best: HTMLDivElement;
  private readonly tuneReadout: HTMLDivElement;
  private readonly finalDrive: HTMLInputElement;
  private readonly brakeBias: HTMLInputElement;
  private readonly gripBias: HTMLInputElement;
  private readonly paintRow: HTMLDivElement;
  private readonly wheelRow: HTMLDivElement;
  private tune: GarageTune;
  private callbacks: GarageCallbacks | null = null;

  constructor() {
    this.root = document.createElement("div");
    this.root.id = "garage";
    this.root.className = "garage hidden";
    this.root.innerHTML = `
      <div class="garage-panel">
        <div class="garage-kicker">GARAGE / CAR SELECT</div>
        <div class="garage-title"></div>
        <div class="garage-meta"></div>
        <div class="garage-stats"></div>
        <div class="garage-best"></div>
        <div class="garage-section">
          <div class="garage-label">PAINT</div>
          <div class="garage-swatches garage-paints"></div>
        </div>
        <div class="garage-section">
          <div class="garage-label">WHEELS</div>
          <div class="garage-swatches garage-wheels"></div>
        </div>
        <div class="garage-section">
          <div class="garage-label">TUNING</div>
          <label class="garage-tune">Final drive <input class="garage-final" type="range" min="2.6" max="4.8" step="0.01"><span class="garage-final-val"></span></label>
          <label class="garage-tune">Brake bias (front) <input class="garage-brake" type="range" min="0.52" max="0.76" step="0.01"><span class="garage-brake-val"></span></label>
          <label class="garage-tune">Grip bias (F/R) <input class="garage-grip" type="range" min="-0.12" max="0.12" step="0.01"><span class="garage-grip-val"></span></label>
          <div class="garage-tune-readout"></div>
        </div>
        <div class="garage-actions">
          <button class="garage-btn" data-act="prev">[ Prev</button>
          <button class="garage-btn" data-act="next">Next ]</button>
          <button class="garage-btn primary" data-act="apply">Apply / Drive</button>
          <button class="garage-btn" data-act="close">Close</button>
        </div>
        <div class="garage-help">G garage · [ / ] switch car · R reset run</div>
      </div>`;
    document.body.appendChild(this.root);
    this.title = this.root.querySelector(".garage-title") as HTMLDivElement;
    this.meta = this.root.querySelector(".garage-meta") as HTMLDivElement;
    this.stats = this.root.querySelector(".garage-stats") as HTMLDivElement;
    this.best = this.root.querySelector(".garage-best") as HTMLDivElement;
    this.tuneReadout = this.root.querySelector(".garage-tune-readout") as HTMLDivElement;
    this.finalDrive = this.root.querySelector(".garage-final") as HTMLInputElement;
    this.brakeBias = this.root.querySelector(".garage-brake") as HTMLInputElement;
    this.gripBias = this.root.querySelector(".garage-grip") as HTMLInputElement;
    this.paintRow = this.root.querySelector(".garage-paints") as HTMLDivElement;
    this.wheelRow = this.root.querySelector(".garage-wheels") as HTMLDivElement;
    this.tune = { finalDrive: 3.5, brakeBiasFront: 0.64, gripBias: 0, paint: "#c9142f", paintName: "Crimson Vector", wheelColor: "#202329" };

    this.paintRow.replaceChildren(...PAINTS.map((p) => this.makeSwatch(p.color, p.name, () => {
      this.tune.paint = p.color;
      this.tune.paintName = p.name;
      this.syncSwatches();
      this.emitTune();
    })));
    this.wheelRow.replaceChildren(...WHEELS.map((p) => this.makeSwatch(p.color, p.name, () => {
      this.tune.wheelColor = p.color;
      this.syncSwatches();
      this.emitTune();
    })));

    this.finalDrive.addEventListener("input", () => { this.tune.finalDrive = Number(this.finalDrive.value); this.syncTuneReadout(); this.emitTune(); });
    this.brakeBias.addEventListener("input", () => { this.tune.brakeBiasFront = Number(this.brakeBias.value); this.syncTuneReadout(); this.emitTune(); });
    this.gripBias.addEventListener("input", () => { this.tune.gripBias = Number(this.gripBias.value); this.syncTuneReadout(); this.emitTune(); });

    this.root.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
      if (!btn || !this.callbacks) return;
      const act = btn.dataset.act;
      if (act === "prev") this.callbacks.onPrev();
      else if (act === "next") this.callbacks.onNext();
      else if (act === "close") this.callbacks.onClose();
      else if (act === "apply") this.callbacks.onApply();
    });
  }

  bind(callbacks: GarageCallbacks): void { this.callbacks = callbacks; }

  private makeSwatch(color: string, name: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = "garage-swatch";
    b.style.background = color;
    b.title = name;
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  private emitTune(): void { this.callbacks?.onTuneChange({ ...this.tune }); }

  show(spec: CarSpec, index: number, total: number, tune: GarageTune): void {
    this.root.classList.remove("hidden");
    this.tune = { ...tune };
    this.title.textContent = `${spec.manufacturer} ${spec.name}`;
    this.meta.textContent = `${spec.year} · ${spec.class} · ${spec.layout} · ${index + 1}/${total}`;
    this.stats.innerHTML = `
      <span><b>${spec.stats.powerHp}</b> hp</span>
      <span><b>${spec.stats.torqueNm}</b> Nm</span>
      <span><b>${spec.stats.topSpeedKph}</b> km/h</span>
      <span><b>${spec.stats.zeroTo100.toFixed(1)}</b>s 0-100</span>
      <span><b>${spec.mass}</b> kg</span>
      <span><b>${spec.layout}</b></span>`;
    const entries = loadLeaderboard(spec.id);
    const best = bestScore(entries);
    const top = entries[0];
    this.best.textContent = best > 0
      ? `Best: ${Math.round(best).toLocaleString()} pts · Top speed ${Math.round(top?.topSpeedKmh ?? 0)} km/h · Near misses ${top?.nearMisses ?? 0}`
      : "No score yet for this car.";
    this.finalDrive.value = String(tune.finalDrive);
    this.brakeBias.value = String(tune.brakeBiasFront);
    this.gripBias.value = String(tune.gripBias);
    this.syncSwatches();
    this.syncTuneReadout();
  }

  hide(): void { this.root.classList.add("hidden"); }
  get visible(): boolean { return !this.root.classList.contains("hidden"); }

  private syncSwatches(): void {
    for (const el of Array.from(this.paintRow.children) as HTMLElement[]) {
      const bg = el.style.background || "";
      el.classList.toggle("active", this.colorsMatch(bg, this.tune.paint));
    }
    for (const el of Array.from(this.wheelRow.children) as HTMLElement[]) {
      const bg = el.style.background || "";
      el.classList.toggle("active", this.colorsMatch(bg, this.tune.wheelColor));
    }
  }
  private colorsMatch(a: string, b: string): boolean {
    const hexA = this.toHex(a);
    return hexA === b.toLowerCase() || a.toLowerCase().replace(/\s/g, "") === b.toLowerCase().replace(/\s/g, "");
  }
  private toHex(rgb: string): string {
    const m = rgb.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/i);
    if (!m) return rgb.toLowerCase();
    const h = (n: number) => n.toString(16).padStart(2, "0");
    return `#${h(Number(m[1]))}${h(Number(m[2]))}${h(Number(m[3]))}`;
  }

  private syncTuneReadout(): void {
    (this.root.querySelector(".garage-final-val") as HTMLElement).textContent = this.tune.finalDrive.toFixed(2);
    (this.root.querySelector(".garage-brake-val") as HTMLElement).textContent = `${Math.round(this.tune.brakeBiasFront * 100)}% F`;
    (this.root.querySelector(".garage-grip-val") as HTMLElement).textContent = this.tune.gripBias >= 0 ? `+${(this.tune.gripBias * 100).toFixed(0)}% F` : `${(this.tune.gripBias * 100).toFixed(0)}% F`;
    this.tuneReadout.textContent = `Final drive ${this.tune.finalDrive.toFixed(2)} · Brake ${Math.round(this.tune.brakeBiasFront * 100)}/${Math.round((1 - this.tune.brakeBiasFront) * 100)} · Grip bias ${this.tune.gripBias.toFixed(2)}`;
  }
}
