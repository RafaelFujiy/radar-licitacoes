/**
 * Processo do worker. Por enquanto só sobe e desliga limpo; as filas (BullMQ)
 * entram nos cards #9 e #14.
 */
function log(msg: string): void {
  console.info(JSON.stringify({ level: "info", time: new Date().toISOString(), msg }));
}

log("worker pronto");

// Mantém o processo vivo até receber um sinal de parada.
const keepAlive = setInterval(() => {}, 1 << 30);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    clearInterval(keepAlive);
    log(`worker encerrado (${signal})`);
    process.exit(0);
  });
}
