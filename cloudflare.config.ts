import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "bamboo",
    compatibilityDate: "2026-12-01",
    entrypoint: "./worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
  },
});
