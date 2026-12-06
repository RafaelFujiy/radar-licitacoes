import { ROTULO_STATUS, VARIANTE_STATUS } from "@/components/editais/rotulos";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROTULO_MOTIVO } from "@/lib/chat";
import type { DocumentoResumo } from "@radar/shared";

/** Os arquivos do edital e em que pé cada um está (baixado, lido, indexado ou com erro e o motivo). */
export function ListaDocumentos({ documentos }: { documentos: DocumentoResumo[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Documentos</CardTitle>
      </CardHeader>
      <CardContent>
        {documentos.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nenhum documento encontrado para este edital.</p>
        ) : (
          <ul className="grid gap-2">
            {documentos.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium break-all">{d.nome}</span>
                <span className="flex items-center gap-2">
                  {d.motivoErro ? <span className="text-muted-foreground">{ROTULO_MOTIVO[d.motivoErro]}</span> : null}
                  <Badge variant={VARIANTE_STATUS[d.status]}>{ROTULO_STATUS[d.status]}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
