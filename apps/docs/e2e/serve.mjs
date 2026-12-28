// Serves dist/ the way GitHub Pages does: files as they are, and nothing else.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json",
};
const dist = join(import.meta.dirname, "../dist");
createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  let file = join(dist, normalize(decodeURIComponent(pathname)));
  if (existsSync(file) && statSync(file).isDirectory()) {
    file = join(file, "index.html");
  }
  if (!existsSync(file)) return response.writeHead(404).end();
  response.setHeader(
    "content-type",
    types[extname(file)] ?? "application/octet-stream",
  );
  response.end(readFileSync(file));
}).listen(Number(process.argv[2]), "localhost");
