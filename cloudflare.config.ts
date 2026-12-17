import { bindings, defineConfig, defineWorker, exports } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: defineWorker({
    name: "friday",
    entrypoint: "./server-entry.ts",
    compatibilityDate: "2026-12-17",
    observability: { enabled: true },
    domains: ["friday.nandanvarma.com"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    exports: {
      ChatStream: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      APP_URL: bindings.text(
        mode === "production"
          ? "https://friday.nandanvarma.com"
          : "http://localhost:3000",
      ),
      HYPERDRIVE: bindings.hyperdrive({
        id: "7904a9f3d92b4d36877ee83df0e52d59",
      }),
      CHAT_RATE_LIMITER: bindings.rateLimit({
        namespace: "2001",
        simple: { limit: 20, period: 60 },
      }),
      CHAT_STREAM: bindings.durableObject({
        worker: "friday",
        exportName: "ChatStream",
      }),
      AUTH_SECRET: bindings.secret(),
      GOOGLE_CREDENTIALS: bindings.secret(),
      OPENAI_API_KEY: bindings.secret(),
    },
  }),
}));
