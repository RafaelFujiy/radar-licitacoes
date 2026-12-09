/** Portas do E2E: fora das do `pnpm dev` (3000 web, 3001 api) para os dois poderem rodar juntos. */
export const PORTA_API = 3101;
export const PORTA_WEB = 3100;

export const NOME_BANCO_E2E = "radar_e2e";

const HOSTS_LOCAIS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Servidor Postgres do docker-compose (o mesmo do dev); `DATABASE_URL` do ambiente só decide usuário, senha e porta. */
function urlServidor(): URL {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://radar:radar@127.0.0.1:5433/radar");
  // Trava de segurança: o E2E cria e escreve em banco, então nunca fala com um servidor que não seja local.
  if (!HOSTS_LOCAIS.has(url.hostname)) throw new Error("O E2E só roda contra um Postgres local.");
  return url;
}

/** Banco próprio do E2E, nunca o `radar` de desenvolvimento. */
export function urlBancoE2e(): string {
  const url = urlServidor();
  url.pathname = `/${NOME_BANCO_E2E}`;
  return url.toString();
}

/** Banco de manutenção `postgres`, de onde o `globalSetup` cria o banco do E2E. */
export function urlAdmin(): string {
  const url = urlServidor();
  url.pathname = "/postgres";
  return url.toString();
}

/** Redis do docker-compose, no banco lógico 15: as filas do E2E não se misturam com as do dev (banco 0). */
export const REDIS_URL_E2E = "redis://127.0.0.1:6379/15";

export const URL_API_E2E = `http://127.0.0.1:${PORTA_API}`;
export const URL_WEB_E2E = `http://127.0.0.1:${PORTA_WEB}`;

/** Ambiente do processo com a `DATABASE_URL` trocada pela do banco do E2E (para o `prisma migrate deploy`). */
export function ambienteComBancoE2e(): NodeJS.ProcessEnv {
  return { ...process.env, DATABASE_URL: urlBancoE2e() };
}
