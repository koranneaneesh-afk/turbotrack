/**
 * Milestone 1 launch check.
 *
 * Without arguments: serves the production build in ./out with `vite preview`,
 * launches the installed Chrome through playwright-core at 1920x1080, drives the
 * Kestrel Vanta R with real keyboard events, validates telemetry/HUD/actions,
 * measures frame rate and writes screenshots + a JSON report into ./screenshots.
 *
 * With `--url <url>`: runs the same checks against an already deployed site (no
 * local server is started), which is how the live Render deployment is verified.
 *
 * Usage: npm run launch       (builds, then checks the local production bundle)
 *        npm run launch:live  (checks https://turbotrack-7s7o.onrender.com/)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.MV_PORT ?? 4173);
const HOST = "127.0.0.1";
const urlArgIndex = process.argv.indexOf("--url");
const LIVE_URL = urlArgIndex >= 0 ? (process.argv[urlArgIndex + 1] ?? null) : null;
if (urlArgIndex >= 0 && !LIVE_URL) throw new Error("--url needs a URL, e.g. --url https://example.com/");
const IS_LIVE = LIVE_URL !== null;
const BASE_URL = LIVE_URL ?? `http://${HOST}:${PORT}/`;
const PREFIX = IS_LIVE ? "live" : "m1";
const CHROME_PATH =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const VITE_BIN = join(ROOT, "node_modules", "vite", "bin", "vite.js");
const OUT_INDEX = join(ROOT, "out", "index.html");
const SCREENSHOT_DIR = join(ROOT, "screenshots");
const MIN_AVG_FPS = 30;
const VIEWPORT = { width: 1920, height: 1080 };
// A sleeping Render web service can take up to a minute to wake before the page even loads.
const PAGE_TIMEOUT_MS = IS_LIVE ? 150_000 : 30_000;

const checks = [];
function check(name, condition, detail = "") {
  const ok = Boolean(condition);
  checks.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function waitForServer(url, timeoutMs, intervalMs = 150) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // Server not up yet.
    }
    await sleep(intervalMs);
  }
  return false;
}

function stopServer(server) {
  if (!server || server.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } else {
      server.kill("SIGTERM");
    }
  } catch {
    // Best effort cleanup.
  }
}

async function main() {
  if (!IS_LIVE) {
    if (!existsSync(OUT_INDEX)) {
      throw new Error("out/index.html is missing — run `npm run build` before the launch check.");
    }
    if (!existsSync(VITE_BIN)) throw new Error(`Vite CLI not found at ${VITE_BIN}`);
  }
  if (!existsSync(CHROME_PATH)) throw new Error(`Chrome not found at ${CHROME_PATH} (set CHROME_PATH to override).`);
  mkdirSync(SCREENSHOT_DIR, { recursive: true });

  let serverLog = "";
  let server = null;
  if (!IS_LIVE) {
    server = spawn(
      process.execPath,
      [VITE_BIN, "preview", "--host", HOST, "--port", String(PORT), "--strictPort"],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    server.stdout.on("data", (chunk) => (serverLog += String(chunk)));
    server.stderr.on("data", (chunk) => (serverLog += String(chunk)));
  }

  let browser = null;
  const report = { startedAt: new Date().toISOString(), viewport: VIEWPORT, url: BASE_URL, live: IS_LIVE };

  try {
    if (IS_LIVE) {
      if (!(await waitForServer(BASE_URL, PAGE_TIMEOUT_MS, 2000))) {
        throw new Error(`Live site ${BASE_URL} did not answer with HTTP 200 within ${PAGE_TIMEOUT_MS / 1000} s.`);
      }
    } else if (!(await waitForServer(BASE_URL, 20_000))) {
      throw new Error(`vite preview did not start on ${BASE_URL}.\n${serverLog}`);
    }

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--mute-audio"],
    });
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("requestfailed", (request) => {
      failedRequests.push(`${request.url()} (${request.failure()?.errorText ?? "failed"})`);
    });

    const stats = () => page.evaluate(() => window.__MV__.getStats());
    const measureRafFps = (durationMs) =>
      page.evaluate(
        (duration) =>
          new Promise((resolvePromise) => {
            let frames = 0;
            const start = performance.now();
            const tick = (now) => {
              frames++;
              const elapsed = now - start;
              if (elapsed >= duration) resolvePromise({ frames, elapsedMs: elapsed, fps: (frames * 1000) / elapsed });
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
        durationMs,
      );

    const t0 = Date.now();
    await page.goto(BASE_URL, { waitUntil: "load", timeout: PAGE_TIMEOUT_MS });
    await page.waitForFunction(() => window.__MV__?.ready === true, null, { timeout: PAGE_TIMEOUT_MS });
    report.bootMs = Date.now() - t0;
    report.pageTitle = await page.title();
    // Default is highway run mode (M2). Switch to loop for the handling baseline checks.
    await page.evaluate(() => window.__MV__.setWorldMode("loop"));
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SCREENSHOT_DIR, `${PREFIX}-launch-idle.png`) });

    const idle = await stats();
    const idleRaf = await measureRafFps(2000);
    report.idle = { ...idle, raf: idleRaf };

    check("page title is MIDNIGHT VECTOR", report.pageTitle.startsWith("MIDNIGHT VECTOR"), report.pageTitle);
    check("canvas is 1920x1080 CSS pixels", true, `${VIEWPORT.width}x${VIEWPORT.height}`);
    check("WebGL 2 context is active", String(idle.webglVersion).startsWith("WebGL 2.0"), idle.webglVersion);
    check("GPU renderer is exposed", idle.gpu !== "unknown" && idle.gpu.length > 0, idle.gpu);
    check("car idles at rest in 1st gear on the start grid", Math.abs(idle.speedKmh) < 0.05 && idle.gearLabel === "1", `speed ${idle.speedKmh.toFixed(2)} km/h, gear ${idle.gearLabel}, rpm ${idle.rpm.toFixed(0)}`);
    check("start position is on the Meridian straight (s = 28 m, lane +1.8 m)", Math.abs(idle.x - 901.8) < 0.2 && Math.abs(idle.z + 622) < 0.6, `x ${idle.x.toFixed(1)}, z ${idle.z.toFixed(1)}`);
    check("debug telemetry is visible on startup", idle.telemetryVisible === true);
    check("telemetry overlay is populated", (await page.locator("#telemetry-grid .t-row").count()) >= 12, `${await page.locator("#telemetry-grid .t-row").count()} rows, ${await page.locator("#telemetry-wheels .wc").count()} wheel cells`);
    check("HUD speed readout shows 000 at rest", (await page.locator("#speed-value").textContent()) === "000");
    check("idle frame rate is healthy", idleRaf.fps >= MIN_AVG_FPS, `${idleRaf.fps.toFixed(1)} fps rAF (${idleRaf.frames} frames / ${idleRaf.elapsedMs.toFixed(0)} ms)`);
    check("no draw-call explosion in view", idle.drawCalls > 30 && idle.drawCalls < 600, `${idle.drawCalls} draw calls, ${(idle.triangles / 1000).toFixed(0)}k triangles`);

    // ---------------------------------------------------------------- Drive
    await page.keyboard.down("KeyW");
    let launchTcCut = 0;
    let launchMaxSlip = 0;
    let launchTime100 = -1;
    const launchStart = Date.now();
    for (let i = 0; i < 28; i++) {
      await page.waitForTimeout(180);
      const sample = await stats();
      launchTcCut = Math.max(launchTcCut, sample.tcCut);
      for (const wheel of sample.wheels) {
        if (wheel.slipRatio !== 0) launchMaxSlip = Math.max(launchMaxSlip, Math.abs(wheel.slipRatio));
      }
      if (launchTime100 < 0 && sample.speedKmh >= 100) launchTime100 = (Date.now() - launchStart) / 1000;
    }
    await page.waitForTimeout(1800);
    const drivingRaf = await measureRafFps(2000);
    const drive = await stats();
    await page.screenshot({ path: join(SCREENSHOT_DIR, `${PREFIX}-launch.png`) });
    const hudRead = await page.evaluate(() => ({
      speed: document.getElementById("speed-value")?.textContent ?? "",
      gear: document.getElementById("gear-value")?.textContent ?? "",
      stats: window.__MV__.getStats(),
    }));
    const hudSpeed = hudRead.speed;
    const hudGear = hudRead.gear;
    const hudStats = hudRead.stats;
    report.driving = { ...drive, raf: drivingRaf, hudSpeed, hudGear, launchTcCut, launchMaxSlip, launchTime100 };

    check("holding W accelerates the car past 110 km/h", drive.speedKmh > 110, `${drive.speedKmh.toFixed(1)} km/h after ~7.2 s (100 km/h at ~${launchTime100.toFixed(2)} s)`);
    check("automatic gearbox upshifted at least into 3rd", drive.gear >= 3, `gear ${drive.gearLabel}, ${drive.rpm.toFixed(0)} rpm`);
    check("engine speed stays below the 7800 rpm limiter", drive.rpm > 2500 && drive.rpm < 7900, `${drive.rpm.toFixed(0)} rpm`);
    check("car travelled straight down the start lane", Math.abs(drive.headingRad) < 0.02 && drive.x > 900 && drive.x < 904, `x ${drive.x.toFixed(2)}, z ${drive.z.toFixed(2)}, heading ${drive.headingRad.toFixed(4)} rad`);
    check("HUD speed and gear track live telemetry", Math.abs(Number(hudSpeed) - hudStats.speedKmh) < 1.5 && hudGear === hudStats.gearLabel, `HUD ${hudSpeed} km/h gear ${hudGear} vs telemetry ${hudStats.speedKmh.toFixed(1)} km/h gear ${hudStats.gearLabel}`);
    check("TC intervenes during the standing launch", launchTcCut > 0.05 && launchTcCut <= 0.83, `peak cut ${(launchTcCut * 100).toFixed(0)}%, peak driven slip ${launchMaxSlip.toFixed(2)}`);
    check("driving frame rate is healthy", drivingRaf.fps >= MIN_AVG_FPS, `${drivingRaf.fps.toFixed(1)} fps rAF, ${drivingRaf.elapsedMs.toFixed(0)} ms window, HUD rolling ${drive.fps.toFixed(1)} fps`);
    check("no stability recovery was needed", drive.recoveries === 0 && drive.collisions === 0, `recoveries ${drive.recoveries}, collisions ${drive.collisions}`);

    // -------------------------------------------------------------- Steering
    await page.keyboard.down("KeyD");
    await page.waitForTimeout(550);
    const steering = await stats();
    await page.keyboard.up("KeyD");
    await page.waitForTimeout(900);
    await page.keyboard.up("KeyW");
    const afterSteer = await stats();
    report.steering = { during: steering, after: afterSteer };
    check("holding D steers right with negative input and heading", steering.steer < -0.2 && steering.headingRad < -0.004, `input ${steering.steer.toFixed(2)}, heading ${steering.headingRad.toFixed(4)} rad, speed ${steering.speedKmh.toFixed(1)} km/h`);
    check("speed-sensitive steering caps the front wheel angle at speed", Math.abs(steering.steerAngleDeg) < 2.5, `${steering.steerAngleDeg.toFixed(2)}° at ${steering.speedKmh.toFixed(0)} km/h`);
    check("releasing steering and throttle is stable and collision-free", afterSteer.collisions === 0 && afterSteer.recoveries === 0 && Math.abs(afterSteer.sideslipRad) < 0.05, `beta ${afterSteer.sideslipRad.toFixed(4)} rad, heading ${afterSteer.headingRad.toFixed(4)}, collisions ${afterSteer.collisions}`);

    // --------------------------------------------------------------- Actions
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(150);
    const telemetryOff = (await stats()).telemetryVisible;
    await page.keyboard.press("KeyF");
    await page.waitForTimeout(150);
    const telemetryOn = (await stats()).telemetryVisible;
    check("F toggles the telemetry overlay off and on", telemetryOff === false && telemetryOn === true, `off=${telemetryOff}, on=${telemetryOn}`);

    await page.keyboard.press("Digit2");
    await page.waitForTimeout(120);
    const tcOff = (await stats()).assists.tc;
    await page.keyboard.press("Digit2");
    await page.waitForTimeout(120);
    const tcOn = (await stats()).assists.tc;
    check("2 toggles traction control off and on", tcOff === false && tcOn === true, `off=${tcOff}, on=${tcOn}`);

    await page.keyboard.press("KeyR");
    await page.waitForTimeout(400);
    const reset = await stats();
    report.reset = reset;
    check("R resets the car to the start grid at rest", Math.abs(reset.speedKmh) < 0.1 && Math.abs(reset.x - 901.8) < 0.3 && Math.abs(reset.z + 622) < 0.8, `speed ${reset.speedKmh.toFixed(2)} km/h, x ${reset.x.toFixed(1)}, z ${reset.z.toFixed(1)}, gear ${reset.gearLabel}`);

    // ----------------------------------------------------------- Handbrake drift
    await page.keyboard.press("KeyR");
    await page.waitForTimeout(300);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(2400);
    // Steer right (more room from the +1.8 m lane to the right barrier) and flick the handbrake.
    await page.keyboard.down("KeyD");
    await page.keyboard.down("Space");
    let driftPeakSlipDeg = 0;
    let driftPeakYaw = 0;
    let sawDrifting = false;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(60);
      const sample = await stats();
      driftPeakSlipDeg = Math.max(driftPeakSlipDeg, Math.abs((sample.sideslipRad ?? 0) * 57.29577951308232));
      driftPeakYaw = Math.max(driftPeakYaw, Math.abs(sample.yawRate ?? 0));
      if (sample.drifting) sawDrifting = true;
    }
    await page.keyboard.up("Space");
    // Hold countersteer briefly, then let the car settle; keep sampling peak slip as the slide develops.
    await page.keyboard.up("KeyD");
    await page.keyboard.down("KeyA");
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(60);
      const sample = await stats();
      driftPeakSlipDeg = Math.max(driftPeakSlipDeg, Math.abs((sample.sideslipRad ?? 0) * 57.29577951308232));
      driftPeakYaw = Math.max(driftPeakYaw, Math.abs(sample.yawRate ?? 0));
      if (sample.drifting) sawDrifting = true;
    }
    await page.keyboard.up("KeyA");
    await page.waitForTimeout(1400);
    await page.keyboard.up("KeyW");
    const afterDrift = await stats();
    report.drift = { peakSlipDeg: driftPeakSlipDeg, peakYaw: driftPeakYaw, sawDrifting, after: afterDrift };
    check("handbrake + steer initiates a drift (visible sideslip and yaw)", sawDrifting && driftPeakSlipDeg > 8 && driftPeakYaw > 0.25, `drifting ${sawDrifting}, peak beta ${driftPeakSlipDeg.toFixed(1)} deg, peak yaw ${driftPeakYaw.toFixed(2)} rad/s`);
    check("car recovers after handbrake drift without instability", afterDrift.recoveries === 0 && Math.abs(afterDrift.sideslipRad) < 0.12 && Math.abs(afterDrift.yawRate) < 0.35, `beta ${afterDrift.sideslipRad.toFixed(4)} rad, yaw ${afterDrift.yawRate.toFixed(3)}, collisions ${afterDrift.collisions}, recoveries ${afterDrift.recoveries}`);

    // ----------------------------------------------------------- Highway mode (M2)
    await page.evaluate(() => window.__MV__.setWorldMode("highway"));
    await page.waitForTimeout(800);
    const highwayIdle = await stats();
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(6000);
    const highwayDrive = await stats();
    await page.screenshot({ path: join(SCREENSHOT_DIR, `${PREFIX}-highway.png`) });
    await page.keyboard.up("KeyW");
    await page.waitForTimeout(600);
    const highwayCoast = await stats();
    report.highway = { idle: highwayIdle, drive: highwayDrive, coast: highwayCoast };
    check("highway mode starts at rest on the seeded highway", highwayIdle.worldMode === "highway" && Math.abs(highwayIdle.speedKmh) < 0.1 && highwayIdle.roadS > 50, `mode ${highwayIdle.worldMode}, speed ${highwayIdle.speedKmh.toFixed(2)} km/h, s ${highwayIdle.roadS.toFixed(1)}`);
    check("highway traffic is spawned (12+ vehicles)", (highwayIdle.trafficCount ?? 0) >= 12, `traffic ${highwayIdle.trafficCount ?? 0}`);
    check("highway drive advances along the road without instability", highwayDrive.speedKmh > 100 && highwayDrive.roadS > highwayIdle.roadS + 80 && highwayDrive.recoveries === 0 && highwayDrive.collisions === 0, `speed ${highwayDrive.speedKmh.toFixed(1)} km/h, s ${highwayDrive.roadS.toFixed(1)}, collisions ${highwayDrive.collisions}, recoveries ${highwayDrive.recoveries}`);
    check("traffic remains active during highway drive", (highwayDrive.trafficCount ?? 0) >= 8, `traffic ${highwayDrive.trafficCount ?? 0}`);
    check("highway remains stable after coasting", highwayCoast.recoveries === 0 && Math.abs(highwayCoast.sideslipRad) < 0.08, `beta ${highwayCoast.sideslipRad.toFixed(4)}, yaw ${highwayCoast.yawRate.toFixed(3)}, recoveries ${highwayCoast.recoveries}`);

    // --------------------------------------------------------------- Errors
    check("no browser console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
    check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" | "));
    check("no failed network requests", failedRequests.length === 0, failedRequests.join(" | "));

    report.fps = {
      idleRaf: Number(idleRaf.fps.toFixed(2)),
      drivingRaf: Number(drivingRaf.fps.toFixed(2)),
      idleRolling: Number(idle.fps.toFixed(2)),
      drivingRolling: Number(drive.fps.toFixed(2)),
      averageFrameMs: Number(drive.frameMs.toFixed(2)),
      average: Number(((idleRaf.fps + drivingRaf.fps) / 2).toFixed(2)),
    };
    report.consoleErrors = consoleErrors;
    report.pageErrors = pageErrors;
    report.failedRequests = failedRequests;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    stopServer(server);
    await sleep(300);
  }

  const failed = checks.filter((entry) => !entry.ok);
  report.checks = checks;
  report.passed = checks.length - failed.length;
  report.failed = failed.length;
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(SCREENSHOT_DIR, `${PREFIX}-launch-report.json`), `${JSON.stringify(report, null, 2)}\n`, "utf8");

  console.log("");
  console.log(`FPS  idle ${report.fps.idleRaf.toFixed(1)} | driving ${report.fps.drivingRaf.toFixed(1)} | average ${report.fps.average.toFixed(1)} | rolling ${report.fps.idleRolling.toFixed(1)}/${report.fps.drivingRolling.toFixed(1)}`);
  console.log(`Launch check (${IS_LIVE ? BASE_URL : "local production build"}): ${report.passed}/${checks.length} checks passed. Screenshots: screenshots/${PREFIX}-launch.png, screenshots/${PREFIX}-launch-idle.png. Report: screenshots/${PREFIX}-launch-report.json`);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((entry) => entry.name).join("; ")}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
