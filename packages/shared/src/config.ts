import type { z } from "zod";

/** Erro de boot: lista cada variável de ambiente faltando ou inválida. */
export class ConfigError extends Error {
  constructor(public readonly problemas: readonly string[]) {
    super(`Configuração inválida:\n${problemas.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "ConfigError";
  }
}

/**
 * Único ponto do repositório que lê variáveis de ambiente.
 * Cada app passa o próprio schema; o boot para se algo faltar ou estiver errado.
 */
export function loadConfig<S extends z.ZodType>(
  schema: S,
  env: Record<string, string | undefined> = process.env,
): z.infer<S> {
  const result = schema.safeParse(env);
  if (result.success) return result.data;

  const problemas = result.error.issues.map((issue) => {
    const nome = issue.path.join(".") || "(raiz)";
    const faltando = issue.code === "invalid_type" && env[nome] === undefined;
    return faltando ? `${nome}: obrigatória e não definida` : `${nome}: ${issue.message}`;
  });
  throw new ConfigError(problemas);
}
