/**
 * Production static server for the built game in ./out.
 *
 * `npm start` runs this (Render Web Service). Node built-ins only, binds to
 * 0.0.0.0:$PORT (Render injects PORT, default 10000), serves hashed assets with
 * immutable caching and falls back to index.html for route-like paths such as
 * the legacy /play bookmark.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "out");
const INDEX_FILE = join(OUT_DIR, "index.html");
const HOST = process.env.HOST ?? "0.0.0.0";
const parsedPort = Number.parseInt(process.env.PORT ?? "", 10);
const PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 10000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

// Vite emits content-hashed bundles (index-AbCdEf12.js/.css) that never change under the same name.
const HASHED_ASSET = /-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;

function isFile(filePath) {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function sendText(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(`${body}\n`, "utf8");
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(res.req.method === "HEAD" ? undefined : payload);
}

function sendFile(req, res, filePath, cacheControl) {
  const stats = statSync(filePath);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": stats.size,
    "Cache-Control": cacheControl,
    "Last-Modified": stats.mtime.toUTCString(),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

function handleRequest(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendText(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  } catch {
    sendText(res, 400, "Bad Request");
    return;
  }
  if (pathname.includes("\0")) {
    sendText(res, 400, "Bad Request");
    return;
  }
  const segments = pathname.split(/[/\\]+/);
  if (segments.includes("..")) {
    sendText(res, 403, "Forbidden");
    return;
  }

  const relativePath = segments.filter((segment) => segment.length > 0).join("/");
  if (relativePath.length === 0) {
    sendFile(req, res, INDEX_FILE, "no-cache");
    return;
  }

  const candidate = resolve(OUT_DIR, relativePath);
  if (candidate !== OUT_DIR && !candidate.startsWith(OUT_DIR + sep)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  if (isFile(candidate)) {
    const cacheControl = HASHED_ASSET.test(relativePath)
      ? "public, max-age=31536000, immutable"
      : "no-cache";
    sendFile(req, res, candidate, cacheControl);
    return;
  }

  // Route-like paths without a file extension (for example /play) boot the game.
  if (extname(relativePath) === "") {
    sendFile(req, res, INDEX_FILE, "no-cache");
    return;
  }
  sendText(res, 404, "Not Found");
}

if (!existsSync(INDEX_FILE)) {
  console.error("out/index.html is missing. Run `npm run build` before `npm start`.");
  process.exit(1);
}

const server = createServer(handleRequest);
server.on("error", (error) => {
  console.error(`[MIDNIGHT VECTOR] Server error: ${error.message}`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`MIDNIGHT VECTOR serving ./out on http://${HOST}:${PORT}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
