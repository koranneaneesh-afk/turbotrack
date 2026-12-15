import React from "react";
import { LOGO_TAGLINE } from "./logo/geometry";

export type { LogoTone } from "./logo/geometry";
type LogoTone = "on-dark" | "on-light" | "mono";

export interface TurbotrackLogoProps {
  variant?: "full" | "compact" | "mark";
  size?: "sm" | "md" | "lg";
  className?: string;
  subtitle?: string;
  tone?: LogoTone;
}

export interface TurbotrackMarkProps {
  className?: string;
  title?: string;
  tone?: LogoTone;
  detail?: "auto" | "full" | "small";
}

const SIZES = {
  sm: { mark: "h-8 w-8", word: "text-lg", gap: "gap-2.5" },
  md: { mark: "h-11 w-11", word: "text-2xl", gap: "gap-3" },
  lg: {
    mark: "h-[clamp(2.75rem,min(13vw,12vh),4rem)] w-[clamp(2.75rem,min(13vw,12vh),4rem)]",
    word: "text-[clamp(1.5rem,min(8.4vw,7vh),2.6rem)]",
    gap: "gap-[clamp(0.75rem,3.5vw,1rem)]",
  },
} as const;

const TONES: Record<LogoTone, { main: string; accent: string; bars: readonly string[]; tagline: string }> = {
  "on-dark": { main: "text-lc-chalk", accent: "text-lc-volt", bars: ["bg-lc-volt", "bg-[#00d4c7]", "bg-lc-crimson"], tagline: "text-lc-slate" },
  "on-light": { main: "text-lc-void", accent: "text-lc-volt", bars: ["bg-lc-volt", "bg-[#00d4c7]", "bg-lc-crimson"], tagline: "text-lc-slate" },
  mono: { main: "text-current", accent: "text-current", bars: ["bg-current", "bg-current", "bg-current"], tagline: "" },
};

export const TurbotrackMark: React.FC<TurbotrackMarkProps> = ({
  className = "h-10 w-10",
  title = "Turbotrack",
  tone = "on-dark",
}) => {
  const a11y = title ? ({ role: "img", "aria-label": title } as const) : ({ "aria-hidden": true } as const);
  const accent = tone === "mono" ? "currentColor" : "#FF5A1F";
  const ink = tone === "mono" ? "currentColor" : tone === "on-light" ? "#141821" : "#F5F7FA";
  const teal = tone === "mono" ? "currentColor" : "#00D4C7";
  return (
    <span className={`inline-block aspect-square ${className}`} {...a11y}>
      <svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" className="block size-full">
        <defs>
          <linearGradient id="tt-badge" x1="10" y1="10" x2="118" y2="118" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#2A2F3D" />
            <stop offset="1" stopColor="#0B0D12" />
          </linearGradient>
        </defs>
        <path d="M24 10H118L104 118H10L24 10Z" fill="url(#tt-badge)" stroke="#3A4157" strokeWidth="2" />
        <path d="M86 30H108L103 46H86L74 96H54L66 46H38L42 30H86Z" fill={accent} />
        <path d="M90 56L112 72L84 92L88 76L100 72L92 66L90 56Z" fill={ink} opacity="0.95" />
        <path d="M18 104L110 104L107 112L15 112L18 104Z" fill={teal} opacity="0.9" />
      </svg>
    </span>
  );
};

const Tagline = ({ text }: { text: string }) => {
  const groups = text.split(" ").reduce<string[]>((acc, word) => {
    const prev = acc[acc.length - 1];
    if (prev !== undefined && /^\d[\d.,]*$/.test(prev)) acc[acc.length - 1] = `${prev}\u00A0${word}`;
    else acc.push(word);
    return acc;
  }, []);
  return <>{groups.map((g, i) => <React.Fragment key={i}>{i > 0 ? " " : null}<span className="whitespace-nowrap">{g}</span></React.Fragment>)}</>;
};

export const TurbotrackLogo: React.FC<TurbotrackLogoProps> = ({
  variant = "full",
  size,
  className = "",
  subtitle = "Cut through traffic. Own the highway.",
  tone = "on-dark",
}) => {
  if (variant === "mark") return <TurbotrackMark className={className || "h-10 w-10"} tone={tone} />;
  const s = SIZES[size ?? (variant === "compact" ? "sm" : "md")];
  const t = TONES[tone];
  return (
    <div translate="no" dir="ltr" data-toast-avoid="" className={`inline-flex max-w-full items-center select-none ${s.gap} ${className}`}>
      <TurbotrackMark className={`${s.mark} shrink-0`} title="" tone={tone} />
      <div className="flex min-w-0 flex-col justify-center">
        <div className={`${s.word} font-lc-display font-black uppercase italic leading-none tracking-[-0.04em]`}>
          <span className={t.main}>Turbo</span>
          <span className={t.accent}>track</span>
        </div>
        {variant === "full" ? (
          <div className="mt-2 flex items-center gap-2">
            <span className="flex -skew-x-12 items-center gap-[3px]" aria-hidden>
              {t.bars.map((b, i) => <span key={i} className={`h-[5px] w-4 ${b}`} />)}
            </span>
            <span className={`font-lc-mono text-[11px] font-bold tracking-[0.24em] text-balance uppercase ${t.tagline}`}>
              <Tagline text={subtitle} />
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
};