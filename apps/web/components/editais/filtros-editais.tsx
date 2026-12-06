import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TODOS, type ParametrosUrl } from "@/lib/editais";
import { StatusProcessamentoSchema } from "@radar/shared";
import Link from "next/link";
import { ROTULO_STATUS } from "./rotulos";

const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
]; // prettier-ignore

function valor(params: ParametrosUrl, chave: string): string | undefined {
  const bruto = params[chave];
  return Array.isArray(bruto) ? bruto[0] : bruto;
}

/** Formulário GET: ao enviar, os filtros viram querystring, e a URL passa a ser o link compartilhável. */
export function FiltrosEditais({ params }: { params: ParametrosUrl }) {
  return (
    <form method="get" action="/editais" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="grid gap-1.5">
        <Label htmlFor="uf">UF</Label>
        <Select name="uf" defaultValue={valor(params, "uf") ?? TODOS}>
          <SelectTrigger id="uf" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todas</SelectItem>
            {UFS.map((uf) => (
              <SelectItem key={uf} value={uf}>
                {uf}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="status">Status de processamento</Label>
        <Select name="status" defaultValue={valor(params, "status") ?? TODOS}>
          <SelectTrigger id="status" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos</SelectItem>
            {StatusProcessamentoSchema.options.map((status) => (
              <SelectItem key={status} value={status}>
                {ROTULO_STATUS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="portalOrigem">Portal de origem</Label>
        <Input id="portalOrigem" name="portalOrigem" placeholder="PNCP" defaultValue={valor(params, "portalOrigem")} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="modalidade">Modalidade</Label>
        <Input
          id="modalidade"
          name="modalidade"
          placeholder="Pregão Eletrônico"
          defaultValue={valor(params, "modalidade")}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="publicadoDe">Publicado de</Label>
        <Input id="publicadoDe" name="publicadoDe" type="date" defaultValue={valor(params, "publicadoDe")} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="publicadoAte">Publicado até</Label>
        <Input id="publicadoAte" name="publicadoAte" type="date" defaultValue={valor(params, "publicadoAte")} />
      </div>

      <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
        <Button type="submit">Filtrar</Button>
        <Button variant="ghost" asChild>
          <Link href="/editais">Limpar filtros</Link>
        </Button>
      </div>
    </form>
  );
}
