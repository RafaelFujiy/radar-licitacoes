import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["@radar/source"] },
  ssr: { resolve: { conditions: ["@radar/source"] } },
});
