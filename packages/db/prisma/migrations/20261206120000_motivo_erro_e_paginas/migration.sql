-- CreateEnum
CREATE TYPE "motivo_erro" AS ENUM ('FORMATO_NAO_SUPORTADO', 'PDF_SEM_TEXTO', 'DOWNLOAD_FALHOU', 'PDF_CORROMPIDO');

-- AlterTable: motivo_erro passa de texto livre para o enum (valores fora do enum viram nulo)
ALTER TABLE "documentos"
  ALTER COLUMN "motivo_erro" TYPE "motivo_erro"
  USING (CASE WHEN "motivo_erro" IN ('FORMATO_NAO_SUPORTADO', 'PDF_SEM_TEXTO', 'DOWNLOAD_FALHOU', 'PDF_CORROMPIDO')
              THEN "motivo_erro"::"motivo_erro" END);

-- CreateTable
CREATE TABLE "paginas" (
    "id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,

    CONSTRAINT "paginas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "paginas_documento_id_numero_key" ON "paginas"("documento_id", "numero");

-- AddForeignKey
ALTER TABLE "paginas" ADD CONSTRAINT "paginas_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
