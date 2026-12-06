import type { ConnectionOptions } from "bullmq";

/**
 * Converte `REDIS_URL` nas opções de conexão do BullMQ. Cada Queue e Worker abre a própria conexão
 * a partir delas (o Worker precisa de uma exclusiva para o comando bloqueante).
 */
export function opcoesRedis(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const db = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0;
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    db,
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}
