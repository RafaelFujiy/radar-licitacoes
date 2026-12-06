import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["source"] },
  ssr: { resolve: { conditions: ["source"] } },
  test: {
    // O eventsource-parser (do AI SDK) expõe um export "source" em .ts; o Node não tira tipos de node_modules,
    // então o Vitest precisa transformá-lo.
    server: { deps: { inline: [/eventsource-parser/, /@ai-sdk\//, /node_modules\/ai\//] } },
  },
});
