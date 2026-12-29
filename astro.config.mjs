import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://intelicraft.dev",
  build: { inlineStylesheets: "never" },
  vite: {
    server: { proxy: { "/api/": "http://127.0.0.1:4323" } },
    build: { assetsInlineLimit: 0 },
  },
  devToolbar: { enabled: false },
});
