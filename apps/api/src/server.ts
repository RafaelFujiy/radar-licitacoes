import { ConfigError } from "@radar/shared";
import { buildApp } from "./app.js";
import { loadApiConfig, type ApiConfig } from "./config.js";

let config: ApiConfig;
try {
  config = loadApiConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const app = buildApp({ logger: { level: config.LOG_LEVEL } });

try {
  await app.listen({ port: config.API_PORT, host: "127.0.0.1" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
