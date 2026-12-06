import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = import.meta.dirname;

export default defineConfig({
  server: { port: 5173 },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        play: resolve(root, "play.html"),
        gallery: resolve(root, "gallery.html"),
      },
    },
  },
});
