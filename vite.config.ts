import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

const root = import.meta.dirname;

/** Clean URLs in dev and preview, matching the rewrites in vercel.json (/play, /gallery, /studio, /credits). */
const PAGES: Record<string, string> = { "/play": "/play.html", "/gallery": "/gallery.html", "/studio": "/studio.html", "/credits": "/credits.html" };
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

export default defineConfig({
  server: { port: 5173 },
  plugins: [cleanUrls()],
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        play: resolve(root, "play.html"),
        gallery: resolve(root, "gallery.html"),
        studio: resolve(root, "studio.html"),
      },
    },
  },
});
