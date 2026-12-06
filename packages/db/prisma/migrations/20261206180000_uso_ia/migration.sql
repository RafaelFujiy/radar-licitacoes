-- CreateEnum
CREATE TYPE "operacao_ia" AS ENUM ('embedding', 'resposta');

-- CreateTable
CREATE TABLE "uso_ia" (
    "id" UUID NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "operacao" "operacao_ia" NOT NULL,
    "provedor" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "tokens_entrada" INTEGER NOT NULL,
    "tokens_saida" INTEGER NOT NULL,
    "custo_microdolares" BIGINT NOT NULL,

    CONSTRAINT "uso_ia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "uso_ia_criado_em_idx" ON "uso_ia"("criado_em");
