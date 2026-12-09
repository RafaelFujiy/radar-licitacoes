import { Card, CardContent, CardHeader } from "@/components/ui/card";

export default function CarregandoEditais() {
  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-6 py-12" aria-busy="true">
      <p className="text-muted-foreground text-sm">Carregando editais…</p>
      {[0, 1, 2].map((n) => (
        <Card key={n} className="animate-pulse">
          <CardHeader>
            <div className="bg-muted h-4 w-2/3 rounded" />
            <div className="bg-muted h-4 w-full rounded" />
          </CardHeader>
          <CardContent>
            <div className="bg-muted h-4 w-1/2 rounded" />
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
