import { once } from "node:events";
import pg from "pg";
import { Redis } from "ioredis";

/** Uma dependência que o /readyz confere. `verificar` rejeita se ela não responder. */
export interface ReadinessCheck {
  nome: string;
  verificar: () => Promise<void>;
}

export const TIMEOUT_CHECK_MS = 2000;

/** Rejeita se a promessa não terminar no prazo: dependência travada conta como fora do ar. */
export async function comTimeout<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`sem resposta em ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promessa, limite]);
  } finally {
    clearTimeout(timer);
  }
}

/** Cria as conexões usadas pelo /readyz e a função que as fecha no desligamento. */
export function criarVerificacoes(urls: { DATABASE_URL: string; REDIS_URL: string }): {
  checks: ReadinessCheck[];
  fechar: () => Promise<void>;
} {
  const pool = new pg.Pool({ connectionString: urls.DATABASE_URL, max: 2, connectionTimeoutMillis: TIMEOUT_CHECK_MS });
  // Sem este ouvinte, um erro numa conexão ociosa derruba o processo.
  pool.on("error", () => {});

  const redis = new Redis(urls.REDIS_URL, {
    lazyConnect: true,
    // Com o Redis fora, o comando falha na hora em vez de ficar na fila esperando reconectar.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
  });
  redis.on("error", () => {});
  void redis.connect().catch(() => {});

  return {
    checks: [
      { nome: "postgres", verificar: async () => void (await pool.query("SELECT 1")) },
      {
        nome: "redis",
        verificar: async () => {
          // Recém-criado ou reconectando: espera ficar pronto (o timeout do /readyz limita a espera).
          if (redis.status !== "ready") await once(redis, "ready");
          await redis.ping();
        },
      },
    ],
    fechar: async () => {
      redis.disconnect();
      await pool.end();
    },
  };
}
