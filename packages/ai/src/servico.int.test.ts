import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { criarServicoIa } from "./servico.js";
import { gastoDoDia, verificarTeto } from "./teto.js";
import { criarModelosFalsos } from "./testing.js";

describe("uso de IA no Postgres", () => {
  let banco: BancoDeTeste;

  beforeAll(async () => {
    banco = await iniciarBancoDeTeste();
  }, 120_000);
  afterAll(() => banco.encerrar());
  beforeEach(async () => {
    await banco.db.usoIa.deleteMany();
  });

  it("grava o uso com tokens reais e custo em micro-dólares inteiros", async () => {
    const { modelos } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      tokensEntrada: 1234,
      tokensSaida: 567,
    });
    const ia = criarServicoIa({ db: banco.db, modelos, tetoDiarioMicrodolares: 120_000 });

    await ia.responder({ sistema: "s", mensagens: [{ role: "user", content: "oi" }] });

    const [uso] = await banco.db.usoIa.findMany();
    expect(uso).toMatchObject({
      operacao: "resposta",
      provedor: "anthropic",
      modelo: "claude-haiku-5-5",
      tokensEntrada: 1234,
      tokensSaida: 567,
      custoMicrodolares: 407n, // 123,4 + 283,5 = 406,9, arredondado para cima
    });
  });

  it("a soma do dia respeita o limite do dia UTC", async () => {
    const dado = (criadoEm: string, custoMicrodolares: bigint) => ({
      criadoEm: new Date(criadoEm),
      operacao: "resposta" as const,
      provedor: "anthropic",
      modelo: "claude-haiku-5-5",
      tokensEntrada: 1,
      tokensSaida: 1,
      custoMicrodolares,
    });
    await banco.db.usoIa.createMany({
      data: [
        dado("2026-12-05T23:59:59.999Z", 1_000_000n), // dia anterior
        dado("2026-12-06T00:00:00.000Z", 70_000n), // primeiro instante do dia
        dado("2026-12-06T23:59:59.999Z", 50_000n), // último instante do dia
        dado("2026-12-07T00:00:00.000Z", 1_000_000n), // dia seguinte
      ],
    });

    expect(await gastoDoDia(banco.db, new Date("2026-12-06T12:00:00Z"))).toBe(120_000n);
    await expect(verificarTeto(banco.db, new Date("2026-12-06T12:00:00Z"), 120_000)).rejects.toMatchObject({
      code: "TETO_DIARIO_ATINGIDO",
    });
    await expect(verificarTeto(banco.db, new Date("2026-12-06T12:00:00Z"), 120_001)).resolves.toBeUndefined();
    // No dia seguinte o gasto de ontem não conta.
    expect(await gastoDoDia(banco.db, new Date("2026-12-08T00:00:00Z"))).toBe(0n);
  });

  it("bloqueia a chamada seguinte depois que o gasto do dia chega ao teto", async () => {
    const { modelos, chat } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      tokensEntrada: 0,
      tokensSaida: 240_000,
    });
    const agora = () => new Date("2026-12-06T10:00:00Z");
    const ia = criarServicoIa({ db: banco.db, modelos, tetoDiarioMicrodolares: 120_000, agora });
    const pedido = { sistema: "s", mensagens: [{ role: "user" as const, content: "oi" }] };

    await ia.responder(pedido); // custa exatamente 120.000
    await expect(ia.responder(pedido)).rejects.toMatchObject({ code: "TETO_DIARIO_ATINGIDO" });
    expect(chat.doGenerateCalls).toHaveLength(1);
  });
});
