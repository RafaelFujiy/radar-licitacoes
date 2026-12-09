import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { semear } from "./seed.js";
import { iniciarBancoDeTeste, type BancoDeTeste } from "./testing.js";

const novoEdital = (pncpId: string) => ({
  pncpId,
  portalOrigem: "PNCP",
  linkOrigem: "https://exemplo.invalid/edital",
  orgao: "Órgão de Teste",
  objeto: "Objeto de teste",
  modalidade: "Pregão Eletrônico",
  uf: "SP",
  valorEstimadoCentavos: 1_000_00n,
  dataPublicacao: new Date("2026-01-01T00:00:00Z"),
});

describe("banco de editais e documentos", () => {
  let banco: BancoDeTeste;

  beforeAll(async () => {
    banco = await iniciarBancoDeTeste();
  }, 120_000);
  afterAll(() => banco.encerrar());
  beforeEach(async () => {
    await banco.db.edital.deleteMany();
  });

  it("cria as tabelas ao aplicar as migrations num banco vazio", async () => {
    const tabelas = await banco.db.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('editais', 'documentos')
      ORDER BY tablename`;

    expect(tabelas.map((t) => t.tablename)).toEqual(["documentos", "editais"]);
  });

  it("recusa um segundo edital com o mesmo pncp_id", async () => {
    await banco.db.edital.create({ data: novoEdital("pncp-repetido") });

    await expect(banco.db.edital.create({ data: novoEdital("pncp-repetido") })).rejects.toMatchObject({
      code: "P2002",
    });
    expect(await banco.db.edital.count()).toBe(1);
  });

  it("não duplica nada quando o seed roda duas vezes", async () => {
    await semear(banco.db);
    const primeira = [await banco.db.edital.count(), await banco.db.documento.count()];

    await semear(banco.db);
    const segunda = [await banco.db.edital.count(), await banco.db.documento.count()];

    expect(primeira).toEqual([3, 3]);
    expect(segunda).toEqual(primeira);
  });

  it("apaga os documentos junto com o edital", async () => {
    await semear(banco.db);
    const edital = await banco.db.edital.findFirstOrThrow();

    await banco.db.edital.delete({ where: { id: edital.id } });

    expect(await banco.db.documento.count({ where: { editalId: edital.id } })).toBe(0);
    expect(await banco.db.documento.count()).toBe(2);
  });
});
