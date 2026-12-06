import { ConfigError } from "@radar/shared";
import { loadWorkerConfig, type WorkerConfig } from "./config.js";

/**
 * Processo do worker. Por enquanto valida a configuração, sobe e desliga limpo;
 * as filas (BullMQ) entram no card #14.
 */
function log(level: "info" | "error", msg: string): void {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg });
  if (level === "error") console.error(line);
  else console.info(line);
}

let config: WorkerConfig;
try {
  config = loadWorkerConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    log("error", err.message);
    process.exit(1);
  }
  throw err;
}

log("info", `worker pronto (log ${config.LOG_LEVEL})`);

// Mantém o processo vivo até receber um sinal de parada.
const keepAlive = setInterval(() => {}, 1 << 30);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    clearInterval(keepAlive);
    log("info", `worker encerrado (${signal})`);
    process.exit(0);
  });
}
