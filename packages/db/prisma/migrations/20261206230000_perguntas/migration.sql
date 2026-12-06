-- CreateTable
CREATE TABLE "perguntas" (
    "id" UUID NOT NULL,
    "edital_id" UUID NOT NULL,
    "pergunta" TEXT NOT NULL,
    "resposta" TEXT NOT NULL,
    "citacoes" JSONB NOT NULL,
    "tokens_entrada" INTEGER NOT NULL,
    "tokens_saida" INTEGER NOT NULL,
    "custo_microdolares" BIGINT NOT NULL,
    "prompt_versao" TEXT NOT NULL,
    "criado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perguntas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "perguntas_edital_id_criado_em_idx" ON "perguntas"("edital_id", "criado_em");

-- AddForeignKey
ALTER TABLE "perguntas" ADD CONSTRAINT "perguntas_edital_id_fkey" FOREIGN KEY ("edital_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;
