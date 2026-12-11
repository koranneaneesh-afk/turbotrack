"use client";

import { useEffect } from "react";

/**
 * A build from the public repository carries neither the cars nor the circuits, and the hosted models on
 * librecorsa.org are sealed (only a build with the content key can open them). So send everyone to the official
 * game, which has every circuit and car, online races and time trials.
 */
export const GAME_URL = "https://librecorsa.org/play";

export default function LaunchGame() {
  useEffect(() => {
    window.location.replace(GAME_URL);
  }, []);

  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center gap-6 bg-lc-void px-6 text-center text-white">
      <meta httpEquiv="refresh" content={`0; url=${GAME_URL}`} />
      <p className="text-sm font-semibold tracking-[0.2em] text-lc-volt uppercase">LibreCorsa</p>
      <h1 className="max-w-xl text-3xl font-bold sm:text-4xl">Opening the full game…</h1>
      <p className="max-w-md text-sm text-white/60">
        Every circuit and car is hosted on librecorsa.org. If nothing happens, use the button below.
      </p>
      <a
        href={GAME_URL}
        className="rounded-full bg-lc-volt px-8 py-3 text-sm font-bold text-lc-void transition hover:brightness-110"
      >
        Play LibreCorsa
      </a>
    </main>
  );
}
