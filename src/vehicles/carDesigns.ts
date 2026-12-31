import { sampleCurve, smoothstep } from "../core/math";
import type { BodyStation, CabinMaterialBands, CabinStation } from "./carGeometry";
import { WHEEL_STYLES, type WheelStyleKey, type WheelStyleSpec } from "./wheelFactory";
import type { CarClass, CarSpec } from "./types";

/** Piecewise control points [u, value]; u runs rear (-1) to front (+1). */
export type Curve = readonly (readonly [number, number])[];

export type WingKind = "none" | "lip" | "ducktail" | "roof" | "gt" | "swan" | "rally";
export type TailKind = "roundQuad" | "bar" | "triple" | "ybar" | "claw" | "vertical" | "dualRound" | "rally" | "boxRound" | "splitBar";
export type HeadKind = "projector" | "slim" | "muscle" | "yblade" | "oval" | "rallyRect" | "claw" | "round";
export type GrilleKind = "wide" | "split" | "scoop" | "mesh" | "minimal";
export type ExhaustKind = "twin" | "quad" | "single" | "centerTwin" | "centerQuad";
export type VentKind = "none" | "twin" | "center" | "scoop";
export type SideVentKind = "none" | "vents" | "scoop" | "strakes";

export interface BodyProfileSpec {
  /** Height of the shoulder line (hood/deck/belt) as a fraction of car height. */
  readonly belt: Curve;
  /** Height of the lower body edge as a fraction of car height. */
  readonly bottom: Curve;
  /** Half width as a fraction of the car's half width. */
  readonly width: Curve;
  /** Waist height as a fraction of car height. */
  readonly side: Curve;
  readonly eTop?: number | Curve;
  readonly eBottom?: number | Curve;
  readonly tuck?: number | Curve;
}

export interface CabinProfileSpec {
  /** Cabin base height as a fraction of car height (buried in the body). */
  readonly base: number;
  /** Greenhouse base width as a fraction of the local body width. */
  readonly inset: number;
  /** Roof width as a fraction of greenhouse base width (tumblehome). */
  readonly tumble: number;
  readonly exponent: number;
  /** Width factor at the extreme front/rear cabin rows. */
  readonly endTaper: number;
  /** Rows of [u, roofHeight / carHeight] from rear glass base to windscreen base. */
  readonly rows: readonly (readonly [number, number])[];
}

export interface CabinBandsSpec {
  readonly roofRearU: number;
  readonly roofFrontU: number;
  readonly pillarRearShare: number;
  readonly pillarFrontShare: number;
  readonly roofRailDepth: number;
  readonly bPillarU: number;
  readonly bPillarHalfWidth: number;
}

export interface CarDesignSpec {
  readonly key: string;
  readonly profile: BodyProfileSpec;
  readonly cabin: CabinProfileSpec;
  readonly bands: CabinBandsSpec;
  readonly wheel: WheelStyleKey;
  readonly wing: WingKind;
  /** Wing half span as a fraction of car half width (roof spoiler: unused). */
  readonly wingSpan: number;
  /** Ducktail rise / wing height above the deck in metres. */
  readonly wingRise: number;
  readonly tail: TailKind;
  readonly head: HeadKind;
  readonly grille: GrilleKind;
  readonly grilleBars: number;
  readonly exhaust: ExhaustKind;
  readonly vents: VentKind;
  readonly sideVent: SideVentKind;
  /** Fender blister bulge multiplier (1 = stock). */
  readonly flares: number;
  /** Door seams and handles per side. */
  readonly doors: 1 | 2;
  readonly splitter: boolean;
  readonly roofRails: boolean;
  readonly stripes: boolean;
  readonly fogLamps: boolean;
  readonly diffuserFins: number;
  /** Extra lower bumper depth in metres for the rear diffuser. */
  readonly diffuserDepth?: number;
}

export interface ResolvedDesign {
  readonly key: string;
  readonly spec: CarDesignSpec;
  readonly wheel: WheelStyleSpec;
  /** Body stations on the longitudinal grid, rear (-z) to front (+z). */
  readonly bodyStations: readonly BodyStation[];
  readonly cabinStations: readonly CabinStation[];
  readonly bands: CabinMaterialBands;
  readonly halfL: number;
  readonly halfW: number;
  readonly height: number;
  readonly peakY: number;
  readonly cabinRearZ: number;
  readonly cabinFrontZ: number;
  readonly cabinBaseY: number;
  readonly roofRearZ: number;
  readonly roofFrontZ: number;
  readonly wheelbaseFrontZ: number;
  readonly wheelbaseRearZ: number;
  /** Smoothed body half width factor at a longitudinal coordinate. */
  readonly widthAtU: (u: number) => number;
}

/**
 * Longitudinal station grid shared by every body. Values mirror the original
 * Kestrel Vanta R loft so the reference coupe keeps its established surfacing.
 */
export const BODY_U: readonly number[] = [
  -1, -0.961, -0.887, -0.779, -0.636, -0.498, -0.303, -0.087, 0.13, 0.325, 0.455, 0.542, 0.649, 0.779, 0.887, 0.961, 1,
];

const BASE_E_TOP: Curve = [
  [-1, 3.4], [-0.887, 4.6], [-0.636, 4.8], [-0.303, 4.6], [0.13, 4.6], [0.455, 4.5], [0.779, 4.2], [0.887, 3.8], [0.961, 3.4], [1, 3.0],
];
const BASE_E_BOTTOM: Curve = [
  [-1, 3.0], [-0.887, 3.4], [-0.636, 3.5], [0, 3.5], [0.5, 3.5], [0.887, 3.2], [0.961, 3.0], [1, 2.8],
];
const BASE_TUCK: Curve = [
  [-1, 0.1], [-0.887, 0.08], [-0.636, 0.07], [0.649, 0.07], [0.887, 0.08], [0.961, 0.09], [1, 0.1],
];

const KESTREL_PROFILE: BodyProfileSpec = {
  belt: [
    [-1, 0.666], [-0.9, 0.704], [-0.75, 0.712], [-0.5, 0.704], [-0.3, 0.688], [-0.087, 0.677], [0.13, 0.671],
    [0.455, 0.651], [0.542, 0.641], [0.649, 0.626], [0.779, 0.602], [0.887, 0.566], [0.961, 0.524], [1, 0.47],
  ],
  bottom: [
    [-1, 0.29], [-0.94, 0.225], [-0.86, 0.185], [-0.75, 0.162], [-0.5, 0.147], [-0.2, 0.14], [0.2, 0.14],
    [0.5, 0.147], [0.78, 0.164], [0.887, 0.182], [0.961, 0.215], [1, 0.263],
  ],
  width: [
    [-1, 0.782], [-0.93, 0.92], [-0.84, 0.975], [-0.7, 0.998], [-0.5, 0.996], [-0.3, 0.947], [-0.1, 0.93], [0.13, 0.935],
    [0.325, 0.944], [0.5, 0.975], [0.66, 0.99], [0.779, 0.96], [0.887, 0.933], [0.961, 0.886], [1, 0.781],
  ],
  side: [
    [-1, 0.473], [-0.75, 0.46], [-0.5, 0.452], [-0.3, 0.444], [-0.087, 0.439], [0.13, 0.435], [0.325, 0.432],
    [0.455, 0.427], [0.649, 0.418], [0.779, 0.409], [0.887, 0.392], [0.961, 0.369], [1, 0.345],
  ],
  eTop: BASE_E_TOP,
  eBottom: BASE_E_BOTTOM,
  tuck: BASE_TUCK,
};

/** Silhouette and trim definitions. Every car in cars.json has its own entry. */
export const CAR_DESIGNS: Readonly<Record<string, CarDesignSpec>> = {
  "kestrel-vanta-r": {
    key: "kestrel-vanta-r",
    profile: KESTREL_PROFILE,
    cabin: {
      base: 0.565, inset: 0.935, tumble: 0.755, exponent: 3.7, endTaper: 0.82,
      rows: [
        [-0.727, 0.676], [-0.671, 0.729], [-0.584, 0.836], [-0.468, 0.943], [-0.346, 0.989], [-0.216, 1.0],
        [-0.065, 0.995], [0.065, 0.968], [0.195, 0.892], [0.312, 0.794], [0.411, 0.71], [0.459, 0.656],
      ],
    },
    bands: { roofRearU: -0.381, roofFrontU: 0.043, pillarRearShare: 0.56, pillarFrontShare: 0.7, roofRailDepth: 0.078, bPillarU: -0.182, bPillarHalfWidth: 0.055 },
    wheel: "twin5", wing: "ducktail", wingSpan: 0.705, wingRise: 0.066,
    tail: "roundQuad", head: "projector", grille: "wide", grilleBars: 2, exhaust: "twin",
    vents: "twin", sideVent: "vents", flares: 1.0, doors: 1, splitter: true, roofRails: false, stripes: false, fogLamps: false, diffuserFins: 4,
  },
  "sable-ionix-s": {
    key: "sable-ionix-s",
    profile: {
      belt: [
        [-1, 0.665], [-0.93, 0.705], [-0.85, 0.715], [-0.7, 0.715], [-0.55, 0.71], [-0.3, 0.695], [0, 0.67], [0.25, 0.655],
        [0.42, 0.66], [0.527, 0.665], [0.62, 0.65], [0.74, 0.6], [0.87, 0.52], [0.95, 0.46], [1, 0.4],
      ],
      bottom: [
        [-1, 0.22], [-0.9, 0.17], [-0.75, 0.145], [-0.5, 0.13], [0, 0.125], [0.5, 0.13], [0.8, 0.15], [0.92, 0.18], [1, 0.24],
      ],
      width: [
        [-1, 0.8], [-0.92, 0.94], [-0.8, 0.995], [-0.62, 1.0], [-0.5, 0.96], [-0.2, 0.945], [0.15, 0.94], [0.4, 0.96],
        [0.6, 0.99], [0.8, 0.975], [0.92, 0.92], [1, 0.8],
      ],
      side: [[-1, 0.48], [-0.6, 0.47], [-0.2, 0.45], [0.3, 0.44], [0.7, 0.42], [1, 0.36]],
      eTop: 5.4, eBottom: 3.6, tuck: 0.075,
    },
    cabin: {
      base: 0.555, inset: 0.9, tumble: 0.71, exponent: 4.0, endTaper: 0.86,
      rows: [
        [-0.36, 0.72], [-0.29, 0.78], [-0.21, 0.87], [-0.13, 0.95], [-0.06, 0.985], [0.04, 0.992], [0.13, 0.985],
        [0.2, 0.94], [0.27, 0.85], [0.34, 0.75], [0.39, 0.672],
      ],
    },
    bands: { roofRearU: -0.06, roofFrontU: 0.13, pillarRearShare: 0.6, pillarFrontShare: 0.73, roofRailDepth: 0.05, bPillarU: -0.045, bPillarHalfWidth: 0.032 },
    wheel: "mesh", wing: "lip", wingSpan: 0.86, wingRise: 0.034,
    tail: "bar", head: "slim", grille: "split", grilleBars: 0, exhaust: "twin",
    vents: "none", sideVent: "none", flares: 1.0, doors: 2, splitter: true, roofRails: false, stripes: false, fogLamps: false, diffuserFins: 4,
  },
  "halcyon-v8-gt": {
    key: "halcyon-v8-gt",
    profile: {
      belt: [
        [-1, 0.69], [-0.94, 0.735], [-0.85, 0.74], [-0.7, 0.735], [-0.6, 0.725], [-0.4, 0.71], [-0.15, 0.69], [0.15, 0.675],
        [0.35, 0.67], [0.5, 0.68], [0.566, 0.675], [0.66, 0.63], [0.78, 0.57], [0.9, 0.5], [0.97, 0.44], [1, 0.4],
      ],
      bottom: [
        [-1, 0.25], [-0.9, 0.19], [-0.75, 0.16], [-0.5, 0.145], [0, 0.14], [0.5, 0.145], [0.8, 0.165], [0.93, 0.2], [1, 0.26],
      ],
      width: [
        [-1, 0.86], [-0.93, 0.97], [-0.82, 1.0], [-0.6, 0.985], [-0.4, 0.955], [-0.1, 0.94], [0.2, 0.95], [0.45, 0.975],
        [0.65, 0.995], [0.82, 0.98], [0.93, 0.93], [1, 0.82],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.455], [0.5, 0.45], [1, 0.38]],
      eTop: 5.8, eBottom: 3.8, tuck: 0.06,
    },
    cabin: {
      base: 0.555, inset: 0.9, tumble: 0.7, exponent: 4.2, endTaper: 0.82,
      rows: [
        [-0.36, 0.74], [-0.28, 0.8], [-0.19, 0.885], [-0.09, 0.955], [-0.01, 0.986], [0.06, 0.99], [0.12, 0.975],
        [0.18, 0.925], [0.24, 0.83], [0.29, 0.74], [0.33, 0.675],
      ],
    },
    bands: { roofRearU: -0.01, roofFrontU: 0.12, pillarRearShare: 0.62, pillarFrontShare: 0.73, roofRailDepth: 0.05, bPillarU: 0.04, bPillarHalfWidth: 0.028 },
    wheel: "five", wing: "ducktail", wingSpan: 0.88, wingRise: 0.09,
    tail: "triple", head: "muscle", grille: "scoop", grilleBars: 2, exhaust: "quad",
    vents: "scoop", sideVent: "none", flares: 1.08, doors: 1, splitter: false, roofRails: false, stripes: true, fogLamps: false, diffuserFins: 4,
  },
  "oryx-strata-rs": {
    key: "oryx-strata-rs",
    profile: {
      belt: [
        [-1, 0.7], [-0.94, 0.745], [-0.86, 0.77], [-0.72, 0.78], [-0.58, 0.765], [-0.5, 0.75], [-0.35, 0.7], [-0.15, 0.66],
        [0.05, 0.645], [0.25, 0.655], [0.45, 0.675], [0.6, 0.69], [0.7, 0.685], [0.8, 0.6], [0.89, 0.5], [0.96, 0.42], [1, 0.36],
      ],
      bottom: [
        [-1, 0.24], [-0.92, 0.175], [-0.82, 0.14], [-0.6, 0.12], [-0.3, 0.11], [0.1, 0.11], [0.45, 0.12], [0.7, 0.13],
        [0.86, 0.16], [0.95, 0.2], [1, 0.25],
      ],
      width: [
        [-1, 0.83], [-0.93, 0.95], [-0.84, 1.0], [-0.72, 0.99], [-0.58, 0.955], [-0.45, 0.94], [-0.2, 0.93], [0.1, 0.935],
        [0.35, 0.955], [0.55, 0.98], [0.72, 0.975], [0.86, 0.93], [0.95, 0.86], [1, 0.74],
      ],
      side: [[-1, 0.52], [-0.6, 0.5], [-0.2, 0.47], [0.2, 0.46], [0.6, 0.43], [1, 0.36]],
      eTop: 5.4, eBottom: 3.8, tuck: 0.075,
    },
    cabin: {
      base: 0.56, inset: 0.87, tumble: 0.68, exponent: 3.6, endTaper: 0.82,
      rows: [
        [-0.22, 0.75], [-0.16, 0.835], [-0.09, 0.92], [-0.03, 0.968], [0.03, 0.978], [0.09, 0.972], [0.14, 0.94],
        [0.19, 0.865], [0.24, 0.76], [0.28, 0.665],
      ],
    },
    bands: { roofRearU: -0.03, roofFrontU: 0.09, pillarRearShare: 0.52, pillarFrontShare: 0.68, roofRailDepth: 0.045, bPillarU: 0.01, bPillarHalfWidth: 0.022 },
    wheel: "turbine", wing: "swan", wingSpan: 0.82, wingRise: 0.26,
    tail: "ybar", head: "yblade", grille: "minimal", grilleBars: 0, exhaust: "centerTwin",
    vents: "none", sideVent: "scoop", flares: 1.22, doors: 1, splitter: true, roofRails: false, stripes: false, fogLamps: false, diffuserFins: 5,
  },
  "bramble-dart-rs": {
    key: "bramble-dart-rs",
    profile: {
      belt: [
        [-1, 0.7], [-0.95, 0.745], [-0.88, 0.755], [-0.76, 0.752], [-0.64, 0.74], [-0.45, 0.72], [-0.2, 0.7], [0.05, 0.685],
        [0.28, 0.67], [0.42, 0.672], [0.5, 0.665], [0.62, 0.63], [0.76, 0.575], [0.88, 0.5], [0.96, 0.43], [1, 0.38],
      ],
      bottom: [
        [-1, 0.23], [-0.9, 0.17], [-0.75, 0.145], [-0.5, 0.135], [0, 0.13], [0.5, 0.135], [0.8, 0.155], [0.92, 0.19], [1, 0.25],
      ],
      width: [
        [-1, 0.82], [-0.93, 0.95], [-0.82, 0.99], [-0.65, 0.97], [-0.45, 0.955], [-0.2, 0.95], [0.1, 0.95], [0.35, 0.965],
        [0.55, 0.985], [0.75, 0.975], [0.9, 0.93], [1, 0.82],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.46], [0.5, 0.44], [1, 0.38]],
      eTop: 5.0, eBottom: 3.5, tuck: 0.08,
    },
    cabin: {
      base: 0.545, inset: 0.905, tumble: 0.72, exponent: 3.8, endTaper: 0.9,
      rows: [
        [-0.93, 0.745], [-0.87, 0.8], [-0.82, 0.88], [-0.79, 0.955], [-0.75, 0.985], [-0.55, 0.995], [-0.35, 0.992],
        [-0.15, 0.982], [0.0, 0.97], [0.12, 0.935], [0.24, 0.86], [0.33, 0.76], [0.4, 0.66],
      ],
    },
    bands: { roofRearU: -0.79, roofFrontU: -0.005, pillarRearShare: 0.68, pillarFrontShare: 0.75, roofRailDepth: 0.055, bPillarU: -0.4, bPillarHalfWidth: 0.036 },
    wheel: "split5", wing: "roof", wingSpan: 0.5, wingRise: 0.07,
    tail: "claw", head: "claw", grille: "split", grilleBars: 0, exhaust: "twin",
    vents: "none", sideVent: "none", flares: 1.05, doors: 2, splitter: false, roofRails: false, stripes: false, fogLamps: true, diffuserFins: 3,
  },
  "northwind-stagewagon": {
    key: "northwind-stagewagon",
    profile: {
      belt: [
        [-1, 0.7], [-0.95, 0.75], [-0.88, 0.765], [-0.78, 0.76], [-0.65, 0.752], [-0.5, 0.74], [-0.3, 0.725], [-0.1, 0.71],
        [0.1, 0.7], [0.3, 0.69], [0.45, 0.68], [0.534, 0.678], [0.65, 0.63], [0.78, 0.575], [0.9, 0.5], [0.97, 0.43], [1, 0.4],
      ],
      bottom: [
        [-1, 0.21], [-0.9, 0.16], [-0.75, 0.14], [-0.5, 0.13], [0, 0.125], [0.5, 0.13], [0.8, 0.15], [0.92, 0.185], [1, 0.24],
      ],
      width: [
        [-1, 0.84], [-0.94, 0.96], [-0.86, 0.995], [-0.72, 0.985], [-0.55, 0.96], [-0.3, 0.95], [0, 0.945], [0.3, 0.955],
        [0.55, 0.985], [0.75, 0.975], [0.9, 0.93], [1, 0.82],
      ],
      side: [[-1, 0.49], [-0.5, 0.47], [0, 0.455], [0.5, 0.44], [1, 0.38]],
      eTop: 5.2, eBottom: 3.5, tuck: 0.075,
    },
    cabin: {
      base: 0.55, inset: 0.9, tumble: 0.74, exponent: 4.0, endTaper: 0.9,
      rows: [
        [-0.95, 0.755], [-0.92, 0.82], [-0.89, 0.9], [-0.86, 0.965], [-0.82, 0.99], [-0.6, 0.996], [-0.35, 0.994],
        [-0.1, 0.985], [0.06, 0.972], [0.16, 0.925], [0.27, 0.8], [0.4, 0.67],
      ],
    },
    bands: { roofRearU: -0.82, roofFrontU: 0.06, pillarRearShare: 0.73, pillarFrontShare: 0.75, roofRailDepth: 0.06, bPillarU: -0.35, bPillarHalfWidth: 0.036 },
    wheel: "aero", wing: "roof", wingSpan: 0.5, wingRise: 0.075,
    tail: "vertical", head: "slim", grille: "wide", grilleBars: 3, exhaust: "twin",
    vents: "none", sideVent: "none", flares: 1.0, doors: 2, splitter: false, roofRails: true, stripes: false, fogLamps: false, diffuserFins: 3,
  },
  "vantage-solenne": {
    key: "vantage-solenne",
    profile: {
      belt: [
        [-1, 0.7], [-0.94, 0.755], [-0.86, 0.775], [-0.74, 0.78], [-0.6, 0.775], [-0.5, 0.765], [-0.35, 0.72], [-0.15, 0.675],
        [0.05, 0.65], [0.25, 0.655], [0.45, 0.675], [0.58, 0.69], [0.68, 0.68], [0.78, 0.58], [0.88, 0.48], [0.96, 0.4], [1, 0.34],
      ],
      bottom: [
        [-1, 0.24], [-0.92, 0.18], [-0.8, 0.145], [-0.55, 0.125], [-0.2, 0.115], [0.2, 0.115], [0.55, 0.125], [0.78, 0.145],
        [0.9, 0.18], [0.97, 0.22], [1, 0.27],
      ],
      width: [
        [-1, 0.86], [-0.9, 0.96], [-0.8, 0.99], [-0.66, 0.985], [-0.5, 0.95], [-0.35, 0.935], [-0.1, 0.92], [0.15, 0.925],
        [0.4, 0.945], [0.6, 0.975], [0.78, 0.97], [0.9, 0.92], [0.97, 0.86], [1, 0.78],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.46], [0.5, 0.44], [1, 0.37]],
      eTop: 3.5, eBottom: 2.9, tuck: 0.09,
    },
    cabin: {
      base: 0.56, inset: 0.88, tumble: 0.72, exponent: 3.0, endTaper: 0.82,
      rows: [
        [-0.3, 0.745], [-0.23, 0.815], [-0.15, 0.89], [-0.07, 0.95], [0.0, 0.98], [0.06, 0.985], [0.12, 0.97],
        [0.18, 0.925], [0.25, 0.845], [0.31, 0.75], [0.36, 0.665],
      ],
    },
    bands: { roofRearU: -0.06, roofFrontU: 0.1, pillarRearShare: 0.55, pillarFrontShare: 0.68, roofRailDepth: 0.05, bPillarU: 0.03, bPillarHalfWidth: 0.022 },
    wheel: "classic5", wing: "none", wingSpan: 0.5, wingRise: 0,
    tail: "dualRound", head: "oval", grille: "minimal", grilleBars: 0, exhaust: "centerQuad",
    vents: "none", sideVent: "strakes", flares: 1.12, doors: 1, splitter: false, roofRails: false, stripes: false, fogLamps: false, diffuserFins: 5,
  },
  "kestrel-apex-t": {
    key: "kestrel-apex-t",
    profile: {
      belt: [
        [-1, 0.685], [-0.94, 0.735], [-0.86, 0.745], [-0.72, 0.742], [-0.55, 0.732], [-0.4, 0.72], [-0.2, 0.705], [0.05, 0.69],
        [0.3, 0.678], [0.5, 0.672], [0.6, 0.66], [0.72, 0.62], [0.84, 0.555], [0.94, 0.48], [1, 0.4],
      ],
      bottom: [
        [-1, 0.24], [-0.9, 0.18], [-0.75, 0.15], [-0.5, 0.14], [0, 0.13], [0.5, 0.135], [0.8, 0.155], [0.92, 0.19], [1, 0.255],
      ],
      width: [
        [-1, 0.82], [-0.93, 0.95], [-0.84, 0.995], [-0.7, 0.985], [-0.55, 0.965], [-0.3, 0.95], [0, 0.945], [0.3, 0.955],
        [0.5, 0.975], [0.68, 0.995], [0.85, 0.975], [0.94, 0.92], [1, 0.8],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.46], [0.5, 0.44], [1, 0.37]],
      eTop: 5.2, eBottom: 3.6, tuck: 0.075,
    },
    cabin: {
      base: 0.55, inset: 0.9, tumble: 0.71, exponent: 4.0, endTaper: 0.87,
      rows: [
        [-0.34, 0.735], [-0.27, 0.79], [-0.19, 0.87], [-0.11, 0.945], [-0.04, 0.982], [0.04, 0.988], [0.11, 0.978],
        [0.17, 0.935], [0.24, 0.85], [0.3, 0.75], [0.35, 0.66],
      ],
    },
    bands: { roofRearU: -0.04, roofFrontU: 0.11, pillarRearShare: 0.6, pillarFrontShare: 0.73, roofRailDepth: 0.05, bPillarU: 0.03, bPillarHalfWidth: 0.033 },
    wheel: "rally6", wing: "rally", wingSpan: 0.88, wingRise: 0.27,
    tail: "rally", head: "rallyRect", grille: "wide", grilleBars: 1, exhaust: "twin",
    vents: "scoop", sideVent: "vents", flares: 1.4, doors: 2, splitter: true, roofRails: false, stripes: false, fogLamps: true, diffuserFins: 4,
  },
  "meridian-visor-gt": {
    key: "meridian-visor-gt",
    profile: {
      belt: [
        [-1, 0.7], [-0.95, 0.75], [-0.88, 0.76], [-0.72, 0.758], [-0.55, 0.75], [-0.4, 0.74], [-0.2, 0.725], [0.05, 0.71],
        [0.3, 0.695], [0.45, 0.69], [0.587, 0.685], [0.7, 0.64], [0.82, 0.57], [0.92, 0.5], [0.97, 0.45], [1, 0.39],
      ],
      bottom: [
        [-1, 0.22], [-0.9, 0.17], [-0.75, 0.145], [-0.5, 0.135], [0, 0.13], [0.5, 0.135], [0.8, 0.155], [0.92, 0.19], [1, 0.25],
      ],
      width: [
        [-1, 0.83], [-0.93, 0.955], [-0.83, 0.995], [-0.68, 0.985], [-0.5, 0.96], [-0.3, 0.95], [0, 0.945], [0.3, 0.955],
        [0.52, 0.98], [0.72, 0.98], [0.87, 0.94], [0.95, 0.88], [1, 0.77],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.46], [0.5, 0.44], [1, 0.37]],
      eTop: 5.6, eBottom: 3.6, tuck: 0.07,
    },
    cabin: {
      base: 0.555, inset: 0.905, tumble: 0.7, exponent: 4.0, endTaper: 0.86,
      rows: [
        [-0.46, 0.74], [-0.38, 0.79], [-0.29, 0.87], [-0.2, 0.945], [-0.12, 0.98], [-0.04, 0.988], [0.05, 0.982],
        [0.12, 0.955], [0.19, 0.895], [0.27, 0.805], [0.34, 0.71], [0.4, 0.64],
      ],
    },
    bands: { roofRearU: -0.12, roofFrontU: 0.05, pillarRearShare: 0.6, pillarFrontShare: 0.73, roofRailDepth: 0.05, bPillarU: -0.03, bPillarHalfWidth: 0.03 },
    wheel: "twin7", wing: "lip", wingSpan: 0.82, wingRise: 0.04,
    tail: "splitBar", head: "claw", grille: "mesh", grilleBars: 3, exhaust: "quad",
    vents: "none", sideVent: "vents", flares: 1.0, doors: 2, splitter: false, roofRails: false, stripes: false, fogLamps: false, diffuserFins: 4,
  },
  "bramble-sprint-club": {
    key: "bramble-sprint-club",
    profile: {
      belt: [
        [-1, 0.72], [-0.95, 0.77], [-0.88, 0.785], [-0.78, 0.78], [-0.62, 0.755], [-0.45, 0.73], [-0.2, 0.715], [0.05, 0.7],
        [0.3, 0.688], [0.44, 0.686], [0.55, 0.665], [0.68, 0.63], [0.84, 0.565], [0.94, 0.49], [1, 0.41],
      ],
      bottom: [
        [-1, 0.24], [-0.9, 0.18], [-0.75, 0.155], [-0.5, 0.145], [0, 0.14], [0.5, 0.145], [0.8, 0.16], [0.92, 0.19], [1, 0.255],
      ],
      width: [
        [-1, 0.86], [-0.94, 0.965], [-0.85, 0.995], [-0.72, 0.985], [-0.55, 0.955], [-0.35, 0.945], [-0.1, 0.945], [0.15, 0.95],
        [0.38, 0.97], [0.58, 0.985], [0.76, 0.97], [0.9, 0.92], [0.97, 0.86], [1, 0.8],
      ],
      side: [[-1, 0.5], [-0.5, 0.48], [0, 0.46], [0.5, 0.44], [1, 0.38]],
      eTop: 5.6, eBottom: 3.8, tuck: 0.06,
    },
    cabin: {
      base: 0.545, inset: 0.91, tumble: 0.76, exponent: 4.2, endTaper: 0.9,
      rows: [
        [-0.95, 0.765], [-0.93, 0.83], [-0.9, 0.895], [-0.86, 0.95], [-0.8, 0.982], [-0.6, 0.992], [-0.35, 0.992],
        [-0.1, 0.984], [0.08, 0.972], [0.2, 0.925], [0.3, 0.815], [0.37, 0.7],
      ],
    },
    bands: { roofRearU: -0.8, roofFrontU: 0.08, pillarRearShare: 0.68, pillarFrontShare: 0.75, roofRailDepth: 0.06, bPillarU: -0.42, bPillarHalfWidth: 0.045 },
    wheel: "steel", wing: "none", wingSpan: 0.5, wingRise: 0,
    tail: "boxRound", head: "round", grille: "mesh", grilleBars: 0, exhaust: "single",
    vents: "none", sideVent: "none", flares: 1.02, doors: 1, splitter: false, roofRails: false, stripes: false, fogLamps: true, diffuserFins: 2,
  },
};

const FALLBACK_BY_CLASS: Readonly<Record<CarClass, string>> = {
  "JDM coupe": "kestrel-vanta-r",
  "sport sedan": "sable-ionix-s",
  muscle: "halcyon-v8-gt",
  supercar: "oryx-strata-rs",
  "hot hatch": "bramble-dart-rs",
  "AWD turbo": "kestrel-apex-t",
  wagon: "northwind-stagewagon",
  exotic: "vantage-solenne",
};

export function designSpecFor(spec: CarSpec): CarDesignSpec {
  return CAR_DESIGNS[spec.id] ?? CAR_DESIGNS[FALLBACK_BY_CLASS[spec.class]] ?? CAR_DESIGNS["kestrel-vanta-r"]!;
}

function resolveCurve(value: number | Curve | undefined, fallback: Curve): Curve {
  if (typeof value === "number") return [[-1, value], [1, value]];
  return value ?? fallback;
}

/** Resolves the design into concrete, car-scaled geometry inputs. */
export function resolveCarDesign(spec: CarSpec): ResolvedDesign {
  const design = designSpecFor(spec);
  const halfL = spec.length * 0.5;
  const halfW = spec.width * 0.5;
  const height = spec.height;
  const p = design.profile;
  const eTopCurve = resolveCurve(p.eTop, BASE_E_TOP);
  const eBottomCurve = resolveCurve(p.eBottom, BASE_E_BOTTOM);
  const tuckCurve = resolveCurve(p.tuck, BASE_TUCK);

  const bodyStations: BodyStation[] = BODY_U.map((u) => {
    const yTop = height * sampleCurve(p.belt, u);
    const yBottom = height * sampleCurve(p.bottom, u);
    const ySide = height * sampleCurve(p.side, u);
    return {
      z: u * halfL,
      hw: halfW * sampleCurve(p.width, u),
      yBottom,
      ySide,
      yTop,
      eTop: sampleCurve(eTopCurve, u),
      eBottom: sampleCurve(eBottomCurve, u),
      tuck: sampleCurve(tuckCurve, u),
    };
  });

  const widthAtU = (u: number): number => sampleCurve(p.width, Math.max(-1, Math.min(1, u)));

  const rows = design.cabin.rows;
  const uRear = rows[0]![0];
  const uFront = rows[rows.length - 1]![0];
  const cabinBaseY = design.cabin.base * height;
  const cabinStations: CabinStation[] = rows.map(([u, yFrac]) => {
    const t = (u - uRear) / Math.max(1e-6, uFront - uRear);
    const envelope = smoothstep(0, 0.22, t) * smoothstep(0, 0.22, 1 - t);
    const taper = design.cabin.endTaper + (1 - design.cabin.endTaper) * envelope;
    const hwBase = halfW * widthAtU(u) * design.cabin.inset * taper;
    return {
      z: u * halfL,
      yBase: cabinBaseY,
      hwBase,
      yTop: Math.max(cabinBaseY + 0.08, height * yFrac),
      hwTop: hwBase * design.cabin.tumble,
      exponent: design.cabin.exponent,
    };
  });

  const b = design.bands;
  const bands: CabinMaterialBands = {
    roofRearZ: b.roofRearU * halfL,
    roofFrontZ: b.roofFrontU * halfL,
    pillarRearShare: b.pillarRearShare,
    pillarFrontShare: b.pillarFrontShare,
    roofRailDepth: b.roofRailDepth,
    bPillarZ: b.bPillarU * halfL,
    bPillarHalfWidth: b.bPillarHalfWidth,
  };

  let peakY = 0;
  for (const st of cabinStations) peakY = Math.max(peakY, st.yTop);

  const a = spec.wheelbase * (1 - spec.weightDistributionFront);
  const bw = spec.wheelbase - a;

  return {
    key: design.key,
    spec: design,
    wheel: WHEEL_STYLES[design.wheel],
    bodyStations,
    cabinStations,
    bands,
    halfL,
    halfW,
    height,
    peakY,
    cabinRearZ: rows[0]![0] * halfL,
    cabinFrontZ: rows[rows.length - 1]![0] * halfL,
    cabinBaseY,
    roofRearZ: bands.roofRearZ,
    roofFrontZ: bands.roofFrontZ,
    wheelbaseFrontZ: a,
    wheelbaseRearZ: -bw,
    widthAtU,
  };
}
