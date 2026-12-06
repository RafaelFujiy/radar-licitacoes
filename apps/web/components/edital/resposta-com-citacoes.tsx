import { segmentarResposta } from "@/lib/citacoes";
import type { Citacao } from "@radar/shared";

/**
 * A resposta final, com cada `[p. N]` virando link para o PDF naquela página, numa aba nova.
 * Enquanto o texto ainda chega (sem citações conferidas), passe `citacoes` vazio: as páginas ficam como texto.
 */
export function RespostaComCitacoes({ resposta, citacoes }: { resposta: string; citacoes: Citacao[] }) {
  return (
    <p className="whitespace-pre-wrap">
      {segmentarResposta(resposta, citacoes).map((s, i) => {
        if (s.tipo === "texto") return <span key={i}>{s.texto}</span>;
        return (
          <span key={i}>
            [{s.plural ? "pp." : "p."}{" "}
            {s.paginas.map((p, j) => (
              <span key={p.pagina}>
                {j > 0 ? ", " : null}
                {p.href ? (
                  <a
                    href={p.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary font-medium underline underline-offset-2"
                  >
                    {p.pagina}
                  </a>
                ) : (
                  p.pagina
                )}
              </span>
            ))}
            ]
          </span>
        );
      })}
    </p>
  );
}
