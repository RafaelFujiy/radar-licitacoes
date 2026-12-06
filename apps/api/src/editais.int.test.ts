import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import type { Prisma } from "@radar/db";
import { ListarEditaisResponseSchema, type ListarEditaisResponse } from "@radar/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

let banco: BancoDeTeste;
let app: FastifyInstance;

function edital(n: number, extra: Partial<Prisma.EditalCreateInput> = {}): Prisma.EditalCreateInput {
  return {
    pncpId: `teste-${n}`,
    portalOrigem: "PNCP",
    linkOrigem: `https://exemplo.invalid/${n}`,
    orgao: `Órgão ${n}`,
    objeto: `Objeto ${n}`,
    modalidade: "Pregão Eletrônico",
    uf: "SP",
    valorEstimadoCentavos: 1_000_00n,
    dataPublicacao: new Date(Date.UTC(2026, 0, n, 12)),
    ...extra,
  };
}

async function listar(query = ""): Promise<ListarEditaisResponse> {
  const res = await app.inject({ method: "GET", url: `/editais${query}` });
  expect(res.statusCode).toBe(200);
  return ListarEditaisResponseSchema.parse(res.json());
}

const orgaos = (r: ListarEditaisResponse) => r.itens.map((i) => i.orgao);

beforeAll(async () => {
  banco = await iniciarBancoDeTeste();
  app = buildApp({ db: banco.db });
  // Publicados em janeiro de 2026, um por dia (o número é o dia).
  await banco.db.edital.createMany({
    data: [
      edital(1, { uf: "MG", modalidade: "Dispensa de Licitação" }),
      edital(2, { uf: "SP", portalOrigem: "ComprasGov" }),
      edital(3, { uf: "RJ", statusProcessamento: "indexado" }),
      edital(4, { uf: "SP", statusProcessamento: "indexado", valorEstimadoCentavos: null }),
      edital(5, { uf: "MG", portalOrigem: "ComprasGov", modalidade: "Dispensa de Licitação" }),
    ],
  });
}, 120_000);

afterAll(async () => {
  await app?.close();
  await banco?.encerrar();
});

describe("GET /editais", () => {
  it("lista do mais recente para o mais antigo", async () => {
    const r = await listar();
    expect(orgaos(r)).toEqual(["Órgão 5", "Órgão 4", "Órgão 3", "Órgão 2", "Órgão 1"]);
    expect(r.proximoCursor).toBeNull();
  });

  it("devolve o valor em centavos como string e nulo quando sigiloso", async () => {
    const r = await listar("?limite=2");
    expect(r.itens.find((i) => i.orgao === "Órgão 4")?.valorEstimadoCentavos).toBeNull();
    expect(r.itens.find((i) => i.orgao === "Órgão 5")?.valorEstimadoCentavos).toBe("100000");
  });

  it("filtra por UF, sem diferenciar maiúsculas", async () => {
    expect(orgaos(await listar("?uf=mg"))).toEqual(["Órgão 5", "Órgão 1"]);
  });

  it("filtra por portal de origem", async () => {
    expect(orgaos(await listar("?portalOrigem=ComprasGov"))).toEqual(["Órgão 5", "Órgão 2"]);
  });

  it("filtra por modalidade", async () => {
    expect(orgaos(await listar("?modalidade=Dispensa%20de%20Licita%C3%A7%C3%A3o"))).toEqual(["Órgão 5", "Órgão 1"]);
  });

  it("filtra por status de processamento", async () => {
    expect(orgaos(await listar("?status=indexado"))).toEqual(["Órgão 4", "Órgão 3"]);
  });

  it("filtra por período, com o dia final inclusive quando vem só a data", async () => {
    expect(orgaos(await listar("?publicadoDe=2026-01-02&publicadoAte=2026-01-04"))).toEqual([
      "Órgão 4",
      "Órgão 3",
      "Órgão 2",
    ]);
  });

  it("aceita instante ISO no período", async () => {
    const r = await listar("?publicadoDe=2026-01-03T12:00:00Z&publicadoAte=2026-01-03T12:00:00Z");
    expect(orgaos(r)).toEqual(["Órgão 3"]);
  });

  it("combina filtros com 'e'", async () => {
    expect(orgaos(await listar("?uf=SP&status=indexado"))).toEqual(["Órgão 4"]);
    expect(orgaos(await listar("?uf=MG&portalOrigem=ComprasGov&publicadoDe=2026-01-02"))).toEqual(["Órgão 5"]);
  });

  it("devolve lista vazia quando nada casa", async () => {
    const r = await listar("?uf=AC");
    expect(r).toEqual({ itens: [], proximoCursor: null });
  });

  it("percorre as páginas pelo cursor sem repetir nem perder item", async () => {
    const vistos: string[] = [];
    let cursor: string | null = null;
    let paginas = 0;
    do {
      const r: ListarEditaisResponse = await listar(`?limite=2${cursor ? `&cursor=${cursor}` : ""}`);
      vistos.push(...orgaos(r));
      cursor = r.proximoCursor;
      paginas++;
    } while (cursor);

    expect(paginas).toBe(3);
    expect(vistos).toEqual(["Órgão 5", "Órgão 4", "Órgão 3", "Órgão 2", "Órgão 1"]);
  });

  it("mantém os filtros ao avançar pelo cursor", async () => {
    const primeira = await listar("?uf=SP&limite=1");
    expect(orgaos(primeira)).toEqual(["Órgão 4"]);
    const segunda = await listar(`?uf=SP&limite=1&cursor=${primeira.proximoCursor}`);
    expect(orgaos(segunda)).toEqual(["Órgão 2"]);
    expect(segunda.proximoCursor).toBeNull();
  });

  it("desempata pelo id quando a data de publicação é igual", async () => {
    const mesmoInstante = new Date(Date.UTC(2025, 5, 1, 12));
    await banco.db.edital.createMany({
      data: [10, 11, 12].map((n) => edital(n, { orgao: `Empate ${n}`, uf: "PR", dataPublicacao: mesmoInstante })),
    });
    const vistos: string[] = [];
    let cursor: string | null = null;
    do {
      const r: ListarEditaisResponse = await listar(`?uf=PR&limite=1${cursor ? `&cursor=${cursor}` : ""}`);
      vistos.push(...orgaos(r));
      cursor = r.proximoCursor;
    } while (cursor);
    expect([...vistos].sort()).toEqual(["Empate 10", "Empate 11", "Empate 12"]);
  });

  it("respeita o limite e informa que há próxima página", async () => {
    const r = await listar("?limite=3");
    expect(r.itens).toHaveLength(3);
    expect(r.proximoCursor).not.toBeNull();
  });

  it.each([
    ["limite acima do máximo (100)", "?limite=101"],
    ["limite zero", "?limite=0"],
    ["UF inválida", "?uf=SPX"],
    ["status desconhecido", "?status=qualquer"],
    ["data inválida", "?publicadoDe=ontem"],
    ["cursor que a API não emitiu", "?cursor=lixo"],
  ])("responde 400 para %s", async (_nome, query) => {
    const res = await app.inject({ method: "GET", url: `/editais${query}` });
    expect(res.statusCode).toBe(400);
  });

  it("aceita o limite máximo", async () => {
    expect((await app.inject({ method: "GET", url: "/editais?limite=100" })).statusCode).toBe(200);
  });
});
