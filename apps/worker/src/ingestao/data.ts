/** Lê `AAAA-MM-DD` e devolve a data à meia-noite UTC. Lança `RangeError` com mensagem clara se não existir. */
export function lerDataIso(texto: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) throw new RangeError(`Data inválida "${texto}": use o formato AAAA-MM-DD (ex.: 2026-12-03)`);
  const data = new Date(`${texto}T00:00:00Z`);
  // 2026-02-31 vira 2026-03-03 no Date: conferimos se o dia sobreviveu.
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== texto) {
    throw new RangeError(`Data inválida "${texto}": esse dia não existe no calendário`);
  }
  return data;
}

/** Dia de hoje no fuso dado (`AAAA-MM-DD`), à meia-noite UTC. O "dia" do agendamento vale no fuso de Brasília. */
export function hojeNoFuso(agora: Date, fuso: string): Date {
  const texto = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
  return lerDataIso(texto);
}

export function diaAnterior(data: Date): Date {
  return new Date(data.getTime() - 24 * 60 * 60 * 1000);
}
