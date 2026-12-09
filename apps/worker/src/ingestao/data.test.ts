import { describe, expect, it } from "vitest";
import { diaAnterior, hojeNoFuso, lerDataIso } from "./data.js";

describe("lerDataIso", () => {
  it("aceita AAAA-MM-DD e devolve meia-noite UTC", () => {
    expect(lerDataIso("2026-12-03").toISOString()).toBe("2026-12-03T00:00:00.000Z");
  });

  it.each(["03/12/2026", "2026-1-3", "2026-12-03T10:00:00Z", "", "ontem"])("recusa o formato errado %j", (texto) => {
    expect(() => lerDataIso(texto)).toThrow(/AAAA-MM-DD/);
  });

  it.each(["2026-02-31", "2026-13-01", "2026-00-10"])("recusa dia que não existe no calendário %s", (texto) => {
    expect(() => lerDataIso(texto)).toThrow(RangeError);
  });
});

describe("hojeNoFuso", () => {
  it("usa o dia de Brasília, não o de UTC (02:00 UTC ainda é o dia anterior em SP)", () => {
    const agora = new Date("2026-12-04T02:00:00Z");
    expect(hojeNoFuso(agora, "America/Sao_Paulo").toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(hojeNoFuso(agora, "UTC").toISOString().slice(0, 10)).toBe("2026-12-04");
  });

  it("diaAnterior volta um dia, inclusive na virada de mês", () => {
    expect(diaAnterior(lerDataIso("2026-03-01")).toISOString().slice(0, 10)).toBe("2026-02-28");
  });
});
