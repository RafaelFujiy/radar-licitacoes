const HOSTS_LOCAIS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Trava de segurança: o `exportar` lê de um banco, e esse banco só pode ser o Postgres local do docker-compose. */
export function exigirBancoLocal(databaseUrl: string): void {
  const { hostname } = new URL(databaseUrl);
  if (!HOSTS_LOCAIS.has(hostname)) {
    throw new Error(`Recusado: o exportar só lê de um Postgres local (host "${hostname}" não é local).`);
  }
}
