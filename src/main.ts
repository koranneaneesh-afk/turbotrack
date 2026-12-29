import "./style.css";
import { Game, type MidnightVectorDebug } from "./game/game";

declare global {
  interface Window {
    __MV__?: MidnightVectorDebug;
  }
}

/**
 * Removes any service worker and Cache Storage left behind by the app this site replaced, so the same URL always
 * serves the current build. MIDNIGHT VECTOR itself registers no worker and uses no Cache Storage.
 */
function retireLegacyOfflineCache(): void {
  try {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
        .catch(() => undefined);
    }
    if ("caches" in window) {
      void caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .catch(() => undefined);
    }
  } catch {
    // Storage access can be blocked by browser privacy settings; the game does not depend on it.
  }
}

async function boot(): Promise<void> {
  retireLegacyOfflineCache();
  const canvas = document.getElementById("viewport");
  const loading = document.getElementById("loading");
  const loadingTitle = loading?.querySelector<HTMLElement>(".loading-title") ?? null;

  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("Missing #viewport canvas");
  }

  try {
    const game = await Game.create(canvas);
    window.__MV__ = game.debugApi;
    game.start();
    // Keep the loading veil for two presented frames so the fade reveals a drawn scene.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        loading?.classList.add("is-done");
      });
    });
  } catch (error) {
    console.error("[MIDNIGHT VECTOR] Failed to start", error);
    loading?.classList.add("is-error");
    if (loadingTitle) {
      const detail = error instanceof Error ? error.message : String(error);
      loadingTitle.textContent = `COULD NOT START MIDNIGHT VECTOR — ${detail}`;
    }
    window.__MV__ = {
      ready: false,
      getStats: () => {
        throw new Error("Game failed to start");
      },
      reset: () => undefined,
      setDriveMode: () => undefined,
      setAssist: () => undefined,
      setWorldMode: () => undefined,
    };
  }
}

void boot();
