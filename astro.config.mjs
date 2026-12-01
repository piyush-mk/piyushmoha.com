import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://piyushmoha.com",
  output: "static",
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "always" },
  devToolbar: { enabled: false },
  vite: { build: { assetsInlineLimit: 0 } },
});
