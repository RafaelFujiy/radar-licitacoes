import { ROTULO_STATUS, VARIANTE_STATUS } from "@/components/editais/rotulos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatarData, formatarDataHora, formatarReais } from "@/lib/formatar";
import type { EditalDetalhe } from "@radar/shared";

/** Objeto, órgão, valor, datas e o link para o portal de origem (onde o edital oficial mora). */
export function CabecalhoEdital({ edital }: { edital: EditalDetalhe }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{edital.orgao}</CardTitle>
        <CardDescription>{edital.objeto}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{edital.uf}</Badge>
          <Badge variant="outline">{edital.modalidade}</Badge>
          <Badge variant="outline">{edital.portalOrigem}</Badge>
          <Badge variant={VARIANTE_STATUS[edital.statusProcessamento]}>
            {ROTULO_STATUS[edital.statusProcessamento]}
          </Badge>
        </div>
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Valor estimado</dt>
            <dd className="font-medium">{formatarReais(edital.valorEstimadoCentavos)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Propostas até</dt>
            <dd className="font-medium">{formatarDataHora(edital.dataEncerramento)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Publicado em</dt>
            <dd className="font-medium">{formatarData(edital.dataPublicacao)}</dd>
          </div>
        </dl>
        <div>
          <Button asChild variant="outline" size="sm">
            <a href={edital.linkOrigem} target="_blank" rel="noopener noreferrer">
              Abrir no portal de origem
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
