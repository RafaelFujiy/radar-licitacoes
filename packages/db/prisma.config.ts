import { defineConfig } from "prisma/config";

// O Prisma CLI não lê o .env sozinho no Prisma 7: carregamos o da raiz do monorepo.
// Sem arquivo (CI, clone limpo) segue só com o ambiente do processo.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch (erro) {
  if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --env-file-if-exists=../../.env --conditions=@radar/source src/executar-seed.ts",
  },
  datasource: {
    // `prisma generate` não conecta no banco; migrate e studio exigem a variável.
    url: process.env.DATABASE_URL ?? "",
  },
});
