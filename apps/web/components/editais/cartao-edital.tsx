import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatarData, formatarDataHora, formatarReais } from "@/lib/formatar";
import type { EditalResumo } from "@radar/shared";
import Link from "next/link";
import { ROTULO_STATUS, VARIANTE_STATUS } from "./rotulos";

export function CartaoEdital({ edital }: { edital: EditalResumo }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          <Link href={`/editais/${edital.id}`} className="hover:underline">
            {edital.orgao}
          </Link>
        </CardTitle>
        <CardDescription>{edital.objeto}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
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
      </CardContent>
    </Card>
  );
}
