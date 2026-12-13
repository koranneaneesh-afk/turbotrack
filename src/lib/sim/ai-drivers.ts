/**
 * The AI drivers: codes, colours, pace and temperament. A table of its own so the lobby (room-ai-roster.ts) reads it
 * without the AI field and its physics.
 */
export interface AiDriverDef {
  code: string;
  teamColorHex: string;
  /** Fraction of the car's limit the driver runs at (at the default skill level) */
  pace: number;
  /** Racecraft temperament: -1 waits for a clear gap and rarely defends ... +1 late lunges and covers every inside */
  aggression?: number;
  /** Lap-to-lap repeatability against the field's `consistency` (-0.1 ... +0.1) */
  consistencyBias?: number;
  /** The driver's full name, shown in the results (a career's rivals); absent: the code */
  name?: string;
}

/** Field in grid order (pole first); the player lines up behind them */
export const AI_DRIVERS: AiDriverDef[] = [
  { code: 'KIG', teamColorHex: '#ff8000', pace: 0.975, aggression: 0.2, consistencyBias: 0.05 },
  { code: 'MUS', teamColorHex: '#ee1a10', pace: 0.968, aggression: 0.5, consistencyBias: -0.05 },
  { code: 'NYA', teamColorHex: '#27f4d2', pace: 0.961, aggression: -0.3, consistencyBias: 0.08 },
  { code: 'RUB', teamColorHex: '#636af4', pace: 0.954, aggression: 0.3, consistencyBias: -0.03 },
  { code: 'HUY', teamColorHex: '#b6babd', pace: 0.947, aggression: -0.5, consistencyBias: 0 },
];

/** Further down the order, for a bigger field (`aiDriversFor`) */
export const AI_RESERVE_DRIVERS: AiDriverDef[] = [
  { code: 'GIS', teamColorHex: '#109e75', pace: 0.951, aggression: 0.6, consistencyBias: -0.06 },
  { code: 'KAR', teamColorHex: '#ff87bc', pace: 0.944, aggression: 0.1, consistencyBias: 0.04 },
  { code: 'NYU', teamColorHex: '#38a6ff', pace: 0.958, aggression: -0.1, consistencyBias: 0.02 },
  { code: 'BUT', teamColorHex: '#e2bc42', pace: 0.94, aggression: 0.4, consistencyBias: -0.02 },
  { code: 'RUH', teamColorHex: '#eef2f6', pace: 0.936, aggression: -0.4, consistencyBias: 0.06 },
  { code: 'KIB', teamColorHex: '#dc4468', pace: 0.947, aggression: 0.8, consistencyBias: -0.08 },
  { code: 'PAL', teamColorHex: '#7c5cff', pace: 0.933, aggression: 0.2, consistencyBias: 0.03 },
  { code: 'TEN', teamColorHex: '#00b8a3', pace: 0.929, aggression: -0.2, consistencyBias: -0.04 },
  { code: 'REY', teamColorHex: '#ff6b35', pace: 0.938, aggression: 0.5, consistencyBias: 0.05 },
  { code: 'OKA', teamColorHex: '#c0c6cc', pace: 0.925, aggression: -0.6, consistencyBias: 0.01 },
  { code: 'SIM', teamColorHex: '#8bd450', pace: 0.942, aggression: 0.3, consistencyBias: -0.03 },
  { code: 'VON', teamColorHex: '#e05c9a', pace: 0.931, aggression: 0.7, consistencyBias: -0.07 },
];

const EXTRA_CODES = [
  'AXL','BLA','CRU','DRI','EKO','FYN','GRD','HZN','ION','JAX','KRO','LUX','MKO','NVR','ORY','PRM','QIK','RAX','SYD','TRQ','UNO','VLT','WAV','XEN','YUK','ZED',
  'ACE','BOS','CYP','DAX','ELI','FOX','GIO','HEX','IVO','JIN','KAI','LEO','MAX','NIX','OZZ','PAX','QUA','REX','SOL','TAI','URI','VAN','WES','XYL','YEN','ZAK',
];

/** A field of `n` AI drivers: the regulars, then reserves, then generated traffic drivers */
export function aiDriversFor(n: number): AiDriverDef[] {
  const base = [...AI_DRIVERS, ...AI_RESERVE_DRIVERS];
  const out: AiDriverDef[] = [];
  const want = Math.max(1, Math.min(n, 80));
  for (let i = 0; i < want; i++) {
    if (i < base.length) { out.push(base[i]); continue; }
    const code = EXTRA_CODES[(i - base.length) % EXTRA_CODES.length] ?? `C${String(i).padStart(2, '0')}`;
    const hue = (i * 47) % 360;
    const h=hue/360, sat=0.68, lig=0.56; const q=lig<0.5?lig*(1+sat):lig+sat-lig*sat; const p=2*lig-q; const hk=(t:number)=>{let tt=t; if(tt<0)tt+=1; if(tt>1)tt-=1; if(tt<1/6) return p+(q-p)*6*tt; if(tt<1/2) return q; if(tt<2/3) return p+(q-p)*(2/3-tt)*6; return p;}; const color = '#'+[h+1/3,h,h-1/3].map((t)=>Math.round(hk(t)*255).toString(16).padStart(2,'0')).join('');
    out.push({
      code,
      teamColorHex: color,
      pace: 0.9 + ((i % 9) * 0.006),
      aggression: ((i % 7) - 3) * 0.12,
      consistencyBias: ((i % 5) - 2) * 0.03,
    });
  }
  return out;
}

/**
 * Codes a driver races under when the player's own code is theirs: made up, as the field's are (no real driver's), and
 * none of the eleven above
 */
const AI_SPARE_CODES = ['ZOL', 'VEK', 'ORA', 'TIB', 'MAV', 'QEN'];

/**
 * The codes the AI drivers race under beside the player's: their own, except a driver whose code is the player's, who
 * takes the first spare code nobody in the race has
 */
export function aiRaceCodes(aiCodes: readonly string[], playerCode: string): string[] {
  const taken = new Set([...aiCodes, playerCode]);
  const free = AI_SPARE_CODES.filter((c) => !taken.has(c));
  return aiCodes.map((code) => (code === playerCode ? (free.shift() ?? code) : code));
}

