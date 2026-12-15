import Link from "next/link";
import { CARS } from "@/lib/cars/car-registry";
import { HostedOnlyPage } from "@/components/home/HostedOnlyPage";
import { CIRCUIT_VENUES, TRACKS } from "@/lib/track-registry";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { withBasePath } from "@/lib/base-path";

export const metadata = {
  title: `${SITE_NAME}: free open-source racing simulator in your browser`,
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

const highlights = [
  { label: "Vehicle dynamics", value: "500 Hz", detail: "tyre, aero and suspension model" },
  { label: "Cars", value: "7", detail: "F1, GT3, prototype and classic" },
  { label: "Circuits", value: "2", detail: "RISE Motordrome layouts" },
  { label: "Runs", value: "3D", detail: "in the browser, no install" },
];

/** Turbotrack's landing page: the game, its cars and circuits, and one clear way in. */
export default function HomePage() {
  if (CIRCUIT_VENUES.length === 0) return <HostedOnlyPage missing="circuits" />;
  if (CARS.length === 0) return <HostedOnlyPage missing="cars" />;

  const featuredCars = [...new Map(CARS.map((c) => [c.physics, c])).values()].slice(0, 4);
  const layouts = TRACKS.map((t) => `${t.layout || t.name} (${(t.lengthM / 1000).toFixed(2)} km)`);

  return (
    <main className="relative min-h-dvh overflow-hidden bg-lc-void text-lc-chalk">
      {/* Track-inspired backdrop */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(1100px 620px at 78% -10%, rgba(204,255,0,0.16), transparent 60%), radial-gradient(900px 520px at 8% 15%, rgba(0,150,255,0.10), transparent 55%), repeating-linear-gradient(115deg, transparent 0 46px, rgba(255,255,255,0.018) 46px 48px)",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 top-24 h-[420px] w-[420px] rounded-full border-[34px] border-white/[0.035] sm:h-[560px] sm:w-[560px]"
      />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-6 py-6 sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-lc-volt text-base font-black text-lc-void">
              T
            </span>
            <span className="text-sm font-black tracking-[0.28em] text-white uppercase">Turbotrack</span>
          </div>
          <nav className="flex items-center gap-2 text-sm">
            <Link className="rounded-full px-3 py-2 text-white/70 transition hover:bg-white/5 hover:text-white" href={withBasePath("/cars")}>
              Cars
            </Link>
            <Link className="rounded-full px-3 py-2 text-white/70 transition hover:bg-white/5 hover:text-white" href={withBasePath("/circuits")}>
              Circuits
            </Link>
            <Link
              className="rounded-full bg-lc-volt px-4 py-2 font-bold text-lc-void transition hover:brightness-110"
              href={withBasePath("/play")}
            >
              Play
            </Link>
          </nav>
        </header>

        <section className="flex flex-1 flex-col justify-center py-14 sm:py-20">
          <p className="mb-4 flex items-center gap-3 text-xs font-bold tracking-[0.32em] text-lc-volt uppercase">
            <span className="inline-block h-px w-10 bg-lc-volt/60" />
            Free and open source racing simulator
          </p>
          <h1 className="max-w-4xl text-5xl leading-[0.95] font-black tracking-tight text-balance sm:text-7xl lg:text-8xl">
            Real racing physics.
            <span className="block text-lc-volt">Right in your browser.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-white/65 sm:text-lg">
            Drive the 2026-spec F1 prototype, a GT3 grid or a classic Porsche on a full 3D circuit. Real tyre, aero and
            suspension physics — and no assists when you choose Pro.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href={withBasePath("/play")}
              className="group inline-flex items-center gap-3 rounded-full bg-lc-volt px-8 py-4 text-base font-black text-lc-void transition hover:brightness-110"
            >
              Start driving
              <span aria-hidden className="transition group-hover:translate-x-0.5">→</span>
            </Link>
            <Link
              href={withBasePath("/cars")}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-6 py-4 text-sm font-bold text-white/85 transition hover:border-white/40 hover:text-white"
            >
              Browse the cars
            </Link>
          </div>

          <dl className="mt-12 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
            {highlights.map((h) => (
              <div key={h.label} className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-white/45 uppercase">{h.label}</dt>
                <dd className="mt-1 text-2xl font-black text-white">{h.value}</dd>
                <dd className="mt-0.5 text-[11px] leading-tight text-white/45">{h.detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="grid gap-4 border-t border-white/10 pt-8 pb-10 lg:grid-cols-2">
          <div>
            <h2 className="text-xs font-bold tracking-[0.24em] text-white/45 uppercase">On the grid</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {featuredCars.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-white">{c.title}</span>
                    <span className="block truncate text-[11px] text-white/45">{c.sub}</span>
                  </span>
                  <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white/55 uppercase">
                    {c.badge}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-bold tracking-[0.24em] text-white/45 uppercase">Circuit</h2>
            <p className="mt-3 text-sm text-white/60">{layouts.join(" · ")}</p>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/45">
              72 m of elevation, banked corners and a lake-side esses — rendered with real sun shadows and a ground that
              follows the circuit&apos;s true shape.
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold text-white/50">
              <span className="rounded-full border border-white/10 px-3 py-1">Pro mode: no TC / ABS / steering assist</span>
              <span className="rounded-full border border-white/10 px-3 py-1">Spin-outs are real</span>
              <span className="rounded-full border border-white/10 px-3 py-1">Keyboard, controller or wheel</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
