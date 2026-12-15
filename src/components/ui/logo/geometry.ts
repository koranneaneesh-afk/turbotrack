/**
 * The one source of the Turbotrack logo: the T emblem, the outlined wordmark, the bars and the
 * lock-up proportions. `TurbotrackLogo.tsx` draws from it at runtime and `scripts/site/build-brand.ts` writes every file in
 * public/branding and public/favicon.ico from it (`npm run brand`), so no rendition is kept by hand.
 *
 * The hex values below are the mark's own colours and are defined only here. Chalk, volt, void, cyan, crimson and
 * slate are the same values as the `lc-*` tokens in globals.css; the badge, its edge and the two badge gradient stops
 * belong to the emblem alone.
 */

/** The one slant of the logo, in degrees: the emblem's glyphs, the wordmark and the three bars all lean this far */
export const LOGO_SLANT_DEG = 12;

export const LOGO_COLORS = {
  chalk: "#F5F7FA",
  volt: "#FF5A1F",
  void: "#08090D",
  cyan: "#00D4C7",
  crimson: "#FF2A3C",
  slate: "#8E96AA",
  badgeTop: "#2A2F3D",
  badgeBottom: "#0B0D12",
  badgeEdge: "#3A4157",
} as const;

/** The emblem is drawn in a 128 unit square; the badge spans 10 to 118 and its edge stroke reaches 9 to 119 */
export const EMBLEM_SIZE = 128;
export const EMBLEM_VIEWBOX = "0 0 128 128";
/** The badge and its edge with no margin: favicons and the downloadable emblem */
export const EMBLEM_TIGHT_VIEWBOX = "9 9 110 110";
/** Below this width in CSS px the small emblem takes over */
export const SMALL_EMBLEM_BELOW_PX = 32;

export type GradientId = "badge" | "volt" | "sheen";

export interface LogoGradient {
  id: GradientId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: readonly { offset: number; color: string; opacity?: number }[];
}

/** A colour, or one of the emblem's gradients */
export type Paint = string | { gradient: GradientId };

export interface LogoLayer {
  d: string;
  fill?: Paint;
  stroke?: Paint;
  strokeWidth?: number;
  strokeOpacity?: number;
  dash?: string;
  /** round line caps */
  round?: boolean;
}

/** Badge layers are drawn as they are; glyph layers inside `GLYPH_TRANSFORM` */
export interface EmblemDrawing {
  badge: readonly LogoLayer[];
  glyphs: readonly LogoLayer[];
}

export const EMBLEM_GRADIENTS: readonly LogoGradient[] = [
  {
    id: "badge",
    x1: 10,
    y1: 10,
    x2: 118,
    y2: 118,
    stops: [
      { offset: 0, color: LOGO_COLORS.badgeTop },
      { offset: 1, color: LOGO_COLORS.badgeBottom },
    ],
  },
  {
    id: "volt",
    x1: 30,
    y1: 24,
    x2: 96,
    y2: 102,
    stops: [{ offset: 0, color: LOGO_COLORS.volt }, { offset: 1, color: LOGO_COLORS.volt }],
  },
  {
    id: "sheen",
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 128,
    stops: [
      { offset: 0, color: "#FFFFFF", opacity: 0.16 },
      { offset: 0.5, color: "#FFFFFF", opacity: 0 },
    ],
  },
];

/** The T emblem's layers sit in the badge's own coordinates */
export const GLYPH_TRANSFORM = "translate(0 0)";

/** Badge silhouette: a forward-leaning trapezoid like a number board */
export const BADGE_PATH = "M24 10H118L104 118H10L24 10Z";
/** The orange T at the heart of the mark */
const T_PATH = "M86 30H108L103 46H86L74 96H54L66 46H38L42 30H86Z";
/** The white exit arrow */
const ARROW_PATH = "M90 56L112 72L84 92L88 76L100 72L92 66L90 56Z";
/** The teal road stripe under the T */
const STRIPE_PATH = "M18 104L110 104L107 112L15 112L18 104Z";

const badgeLayers = (edgeWidth: number): LogoLayer[] => [
  { d: BADGE_PATH, fill: { gradient: "badge" } },
  { d: BADGE_PATH, stroke: LOGO_COLORS.badgeEdge, strokeWidth: edgeWidth },
];

/** The Turbotrack T emblem: orange T, white arrow and teal stripe on a dark trapezoid badge. */
export const EMBLEM: EmblemDrawing = {
  badge: badgeLayers(2),
  glyphs: [
    { d: T_PATH, fill: LOGO_COLORS.volt },
    { d: ARROW_PATH, fill: LOGO_COLORS.chalk },
    { d: STRIPE_PATH, fill: LOGO_COLORS.cyan },
  ],
};

export const EMBLEM_SMALL: EmblemDrawing = {
  badge: badgeLayers(3),
  glyphs: [
    { d: T_PATH, fill: LOGO_COLORS.volt },
    { d: ARROW_PATH, fill: LOGO_COLORS.chalk },
    { d: STRIPE_PATH, fill: LOGO_COLORS.cyan },
  ],
};

/**
 * Single-colour emblem: the badge in one colour with the glyphs cut out of it, so it reads on any background and as an
 * alpha-only (monochrome) app icon.
 */
export interface MonoLayer {
  d: string;
  op: "cut" | "keep";
  /** stroke width; without it the path is filled */
  strokeWidth?: number;
  dash?: string;
  round?: boolean;
}

export interface MonoEmblem {
  shape: string;
  glyphs: readonly MonoLayer[];
}

export const EMBLEM_MONO: MonoEmblem = {
  shape: BADGE_PATH,
  glyphs: [
    { d: T_PATH, op: "cut" },
    { d: ARROW_PATH, op: "cut" },
    { d: STRIPE_PATH, op: "cut" },
  ],
};

export const EMBLEM_MONO_SMALL: MonoEmblem = {
  shape: BADGE_PATH,
  glyphs: [
    { d: T_PATH, op: "cut" },
    { d: ARROW_PATH, op: "cut" },
    { d: STRIPE_PATH, op: "cut" },
  ],
};

/** Mask colours: black removes, white keeps */
export const MASK_COLORS = { cut: "#000000", keep: "#FFFFFF" } as const;

/*
 * The wordmark, TURBO + TRACK, outlined from Orbitron at weight 900 with the app's tracking and the logo's slant.
 * The box is one em tall, the baseline where a `line-height: 1` line box puts it, so it sits where the live text sat.
 * The slanted capitals reach `overhang` past `width` at the right; give the box overflow or padding for that.
 */
// <wordmark:generated> by scripts/site/brand/outline-text.py from Orbitron 900, do not edit by hand
export const WORDMARK = {
  /** One em, in font units; the box is one em tall with the baseline where `line-height: 1` puts it */
  em: 1000,
  /** Advance of the ten letters with their tracking (0.05 em after each, the last one too) */
  width: 8611,
  baseline: 884,
  capHeight: 720,
  /** How far the slanted capitals reach right of the advance box at cap height */
  overhang: 153,
  turbo: "M302 884 421.9 320H139.9L173 164H893L859.9 320H577.9L458 884ZM1011 884Q970.5 884 941 864Q911.5 844 898.7 810.2Q885.8 776.5 894.5 736L1016 164H1171L1051.2 728Q1051.2 728 1051.2 728Q1051.2 728 1051.2 728H1459.2Q1459.2 728 1459.2 728Q1459.2 728 1459.2 728L1579 164H1736L1614.5 736Q1605.8 776.5 1578.2 810.2Q1550.5 844 1512.8 864Q1475.1 884 1435 884H1011ZM2302 884 2145.9 635H2348.9L2473.3 831L2462 884ZM1743 884 1895.8 165H2466.8Q2507.3 165 2536.8 185Q2566.3 205 2579.6 239Q2592.9 273 2584.4 313L2544.8 499Q2536.3 539 2508.6 573Q2480.9 607 2442.9 627Q2404.9 647 2364.4 647L1948.2 648L1898 884ZM1981.5 491H2389.5Q2389.5 491 2389.5 491Q2389.5 491 2389.5 491L2425.9 320Q2425.9 320 2425.9 320Q2425.9 320 2425.9 320H2017.9Q2017.9 320 2017.9 320Q2017.9 320 2017.9 320L1981.5 491Q1981.5 491 1981.5 491Q1981.5 491 1981.5 491ZM2621 884 2774 164H3318Q3358.2 164 3387.4 184Q3416.5 204 3429.9 237.8Q3443.2 271.5 3434.6 312L3405.9 447Q3403.1 460 3399.2 471.5Q3395.2 483 3389.1 493Q3400.1 512 3404.8 537Q3409.4 562 3404.1 587L3372.5 736Q3363.8 776.5 3336.2 810.2Q3308.5 844 3270.5 864Q3232.5 884 3192 884H2621ZM2809.2 728H3217.2Q3217.2 728 3217.2 728Q3217.2 728 3217.2 728L3245.2 596Q3245.2 596 3245.2 596Q3245.2 596 3245.2 596H2837.2Q2837.2 596 2837.2 596Q2837.2 596 2837.2 596L2809.2 728Q2809.2 728 2809.2 728Q2809.2 728 2809.2 728ZM2870.4 440H3250.4Q3250.4 440 3250.4 440Q3250.4 440 3250.4 440L3275.9 320Q3275.9 320 3275.9 320Q3275.9 320 3275.9 320H2895.9Q2895.9 320 2895.9 320Q2895.9 320 2895.9 320L2870.4 440Q2870.4 440 2870.4 440Q2870.4 440 2870.4 440ZM3646 884Q3605.5 884 3576 864Q3546.5 844 3533.7 810.2Q3520.8 776.5 3529.5 736L3619.6 312Q3628.2 271.5 3655.4 237.8Q3682.5 204 3720.5 184Q3758.5 164 3799 164H4223Q4263.2 164 4292.4 184Q4321.5 204 4334.9 237.8Q4348.2 271.5 4339.6 312L4249.5 736Q4240.8 776.5 4213.2 810.2Q4185.5 844 4147.8 864Q4110.1 884 4070 884ZM3686.2 728H4094.2Q4094.2 728 4094.2 728Q4094.2 728 4094.2 728L4180.9 320Q4180.9 320 4180.9 320Q4180.9 320 4180.9 320H3772.9Q3772.9 320 3772.9 320Q3772.9 320 3772.9 320L3686.2 728Q3686.2 728 3686.2 728Q3686.2 728 3686.2 728Z",
  track: "M4624 884 4743.9 320H4461.9L4495 164H5215L5181.9 320H4899.9L4780 884ZM5746 884 5589.9 635H5792.9L5917.3 831L5906 884ZM5187 884 5339.8 165H5910.8Q5951.3 165 5980.8 185Q6010.3 205 6023.6 239Q6036.9 273 6028.4 313L5988.8 499Q5980.3 539 5952.6 573Q5924.9 607 5886.9 627Q5848.9 647 5808.4 647L5392.2 648L5342 884ZM5425.5 491H5833.5Q5833.5 491 5833.5 491Q5833.5 491 5833.5 491L5869.9 320Q5869.9 320 5869.9 320Q5869.9 320 5869.9 320H5461.9Q5461.9 320 5461.9 320Q5461.9 320 5461.9 320L5425.5 491Q5425.5 491 5425.5 491Q5425.5 491 5425.5 491ZM6064 884 6185.6 312Q6194.2 271.5 6221.4 237.8Q6248.5 204 6286.5 184Q6324.5 164 6365 164H6788Q6828.5 164 6858 184Q6887.5 204 6900.9 237.8Q6914.2 271.5 6905.6 312L6784 884H6627L6676.3 652H6268.3L6219 884H6064ZM6301.5 496H6709.5L6746.9 320Q6746.9 320 6746.9 320Q6746.9 320 6746.9 320H6338.9Q6338.9 320 6338.9 320Q6338.9 320 6338.9 320L6301.5 496ZM7096 884Q7055 884 7025.8 864Q6996.5 844 6983.6 810.5Q6970.7 777 6979.5 736L7069.6 312Q7078.3 271 7105.4 237.5Q7132.5 204 7170.3 184Q7208 164 7249 164H7819L7785.9 320H7255.9Q7239.9 320 7229.7 328Q7219.5 336 7215.9 353L7143.2 695Q7139.8 711 7146.5 719.5Q7153.2 728 7169.2 728H7699.2L7666 884ZM7821 884 7974 164H8130L8070.1 446H8211.1L8507 164H8669L8657.6 218L8335.5 524L8527.5 830L8516 884H8354L8177.9 602H8036.9L7977 884Z",
} as const;
// </wordmark:generated>

export type LogoTone = "on-dark" | "on-light" | "mono";

/** Wordmark colours per tone (mono draws in the current text colour) */
export const WORDMARK_TONES: Record<LogoTone, { turbo: string; track: string }> = {
  "on-dark": { turbo: LOGO_COLORS.chalk, track: LOGO_COLORS.volt },
  "on-light": { turbo: LOGO_COLORS.void, track: LOGO_COLORS.volt },
  mono: { turbo: "currentColor", track: "currentColor" },
};

/** The three bars of the full lock-up, in CSS px at the large size: volt, cyan, crimson, slanted like the rest */
export const BARS = {
  width: 16,
  height: 5,
  gap: 3,
  colors: [LOGO_COLORS.volt, LOGO_COLORS.cyan, LOGO_COLORS.crimson],
} as const;

/** The one tagline */
export const LOGO_TAGLINE = "Cut through traffic. Own the highway.";

/**
 * Lock-up proportions in CSS px, as the component draws them. `compact` is the small size (the one most screens use),
 * `full` the large size at its widest. The exported files are drawn at these proportions.
 */
export const LOCKUP = {
  compact: { mark: 32, word: 18, gap: 10 },
  full: {
    mark: 64,
    word: 41.6,
    gap: 16,
    /** space between the wordmark and the bars row */
    rowGap: 8,
    /** space between the bars and the tagline */
    barsToTagline: 8,
    tagline: { size: 11, tracking: 0.24, lineHeight: 1.5 },
  },
} as const;

/** Clear space round any lock-up: half the emblem's width. Smallest sizes: emblem 16 px, compact lock-up 96 px wide. */
export const CLEAR_SPACE_RATIO = 0.5;
export const MIN_EMBLEM_PX = 16;
export const MIN_COMPACT_WIDTH_PX = 96;
