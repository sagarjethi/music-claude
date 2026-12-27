import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const root = import.meta.dirname;

/** Clean URLs in dev and preview, matching the rewrites in vercel.json (/play, /gallery, /review, /studio, /credits). */
const PAGES: Record<string, string> = { "/play": "/play.html", "/gallery": "/gallery.html", "/review": "/review.html", "/studio": "/studio.html", "/credits": "/credits.html" };
function cleanUrls(): Plugin {
  const rewrite = (req: { url?: string }) => {
    const [path = "", query] = (req.url ?? "").split("?");
    const target = PAGES[path.replace(/\/$/, "")];
    if (target) req.url = query ? `${target}?${query}` : target;
  };
  return {
    name: "airtaal-clean-urls",
    configureServer(server) { server.middlewares.use((req, _res, next) => { rewrite(req); next(); }); },
    configurePreviewServer(server) { server.middlewares.use((req, _res, next) => { rewrite(req); next(); }); },
  };
}

/** Dev and preview send the security headers of vercel.json, so a page the policy breaks fails here first. */
function securityHeaders(): Record<string, string> {
  const { headers } = JSON.parse(readFileSync(resolve(root, "vercel.json"), "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const all = headers.find((h) => h.source === "/(.*)");
  return Object.fromEntries((all?.headers ?? []).map((h) => [h.key, h.value]));
}

export default defineConfig({
  server: { port: 5173, headers: securityHeaders() },
  preview: { headers: securityHeaders() },
  plugins: [cleanUrls()],
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        play: resolve(root, "play.html"),
        gallery: resolve(root, "gallery.html"),
        review: resolve(root, "review.html"),
        studio: resolve(root, "studio.html"),
      },
    },
  },
});
