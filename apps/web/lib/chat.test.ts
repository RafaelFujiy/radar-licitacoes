import { describe, expect, it } from "vitest";
import { chatHabilitado, classificarErro, estadoDaProntidao } from "./chat";

describe("estadoDaProntidao", () => {
  it("200 libera o chat", () => {
    expect(estadoDaProntidao(200, { status: "pronto" })).toEqual({ tipo: "pronto" });
  });

  it.each(["indexando", "processando"])("409 %s: preparando o edital, chat desabilitado", (status) => {
    const estado = estadoDaProntidao(409, { status });
    expect(estado).toEqual({ tipo: "preparando" });
    expect(chatHabilitado(estado!)).toBe(false);
  });

  it("422: sem documentos legíveis, com os motivos, chat desabilitado", () => {
    const estado = estadoDaProntidao(422, {
      erro: "sem_documentos_legiveis",
      mensagem: "x",
      motivos: ["PDF_SEM_TEXTO"],
    });
    expect(estado).toEqual({ tipo: "sem_leitura", motivos: ["PDF_SEM_TEXTO"] });
    expect(chatHabilitado(estado!)).toBe(false);
  });

  it("não conclui nada de 404, 500 ou corpo estranho", () => {
    expect(estadoDaProntidao(404, {})).toBeNull();
    expect(estadoDaProntidao(500, null)).toBeNull();
    expect(estadoDaProntidao(409, { status: "outro" })).toBeNull();
    expect(estadoDaProntidao(422, { qualquer: 1 })).toBeNull();
  });
});

describe("classificarErro (erro do useChat)", () => {
  it("409 vira preparando (a tela volta a tentar a cada 5 s)", () => {
    expect(classificarErro('{"status":"indexando"}')).toEqual({ estado: { tipo: "preparando" } });
  });

  it("422 vira sem leitura, com os motivos", () => {
    const corpo = JSON.stringify({ erro: "sem_documentos_legiveis", mensagem: "x", motivos: ["PDF_CORROMPIDO"] });
    expect(classificarErro(corpo)).toEqual({ estado: { tipo: "sem_leitura", motivos: ["PDF_CORROMPIDO"] } });
  });

  it("o código do teto vira o aviso de limite diário", () => {
    expect(classificarErro("teto_diario_atingido")).toEqual({ aviso: "teto" });
  });

  it("erro do provedor, 502, proxy fora do ar e texto desconhecido viram erro ao responder", () => {
    for (const m of ["erro_provedor", '{"erro":"provedor_indisponivel"}', "Failed to fetch", ""]) {
      expect(classificarErro(m)).toEqual({ aviso: "provedor" });
    }
  });
});
