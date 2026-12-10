/** Caixa do dia: total, formas de pagamento e por técnico. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { formatBRL as formatMoney } from "../../shared/format";
import { DateInput, parseDateInput, formatDateInput } from "./date-input";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card } from "./ui";
import { hojeISO } from "./status";

function formatBRL(value: number): string {
  return formatMoney(value ?? 0);
}

type Caixa = {
  total: number; por_forma: Record<string, number>;
  por_prestador: Array<{ prestador_name: string; total: number; visitas: number }>;
  servicos: number; taxas_visita: number; sinais: number;
};

export function CaixaView() {
  const [data, setData] = useState(hojeISO());
  const [caixa, setCaixa] = useState<Caixa | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar(d: string) {
    setErro("");
    setCarregando(true);
    try {
      const c = await api<Caixa>("GET", `/api/owner/caixa?data=${d}`);
      setCaixa(c);
    } catch (e) {
      setCaixa(null);
      setErro((e as Error).message || "Não foi possível carregar o caixa.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  const vazio = caixa && caixa.total === 0 && caixa.servicos === 0;

  return (
    <div class="screen">
      <ScreenTitle title="Caixa" subtitle="Entradas do dia por forma e por técnico." />
      <DateInput
        value={formatDateInput(data)}
        onChange={(v) => {
          const iso = parseDateInput(v);
          if (iso) setData(iso);
        }}
      />
      {erro && <ErrorRetry erro={erro} onRetry={() => carregar(data)} />}
      {carregando && !caixa && !erro && <Skeleton rows={3} />}
      {caixa && (
        <>
          <p class="font-mono" style={{ fontSize: 32, fontWeight: 700, margin: "20px 0 4px" }}>{formatBRL(caixa.total)}</p>
          <p class="muted-sm" style={{ margin: 0 }}>
            {caixa.servicos} serviços · {formatBRL(caixa.taxas_visita)} em taxas · {formatBRL(caixa.sinais)} em sinais
          </p>
          {vazio && (
            <EmptyState
              title="Caixa zerado neste dia"
              body="Quando um serviço for concluído com pagamento, o valor entra aqui."
            />
          )}
          {!vazio && (
            <>
              <h2 class="section-h">Por forma</h2>
              {Object.keys(caixa.por_forma).length === 0 && (
                <p class="muted">Sem lançamentos por forma.</p>
              )}
              {Object.entries(caixa.por_forma).map(([forma, valor]) => (
                <Card key={forma}>
                  <div class="row-between">
                    <span>{forma}</span>
                    <span class="font-mono" style={{ fontWeight: 600 }}>{formatBRL(valor)}</span>
                  </div>
                </Card>
              ))}
              <h2 class="section-h">Por técnico</h2>
              {caixa.por_prestador.length === 0 && (
                <EmptyState title="Sem lançamentos por técnico" body="Visitas de execução concluídas aparecem agrupadas aqui." />
              )}
              {caixa.por_prestador.map((p) => (
                <Card key={p.prestador_name}>
                  <div class="row-between">
                    <span>{p.prestador_name} ({p.visitas})</span>
                    <span class="font-mono" style={{ fontWeight: 600 }}>{formatBRL(p.total)}</span>
                  </div>
                </Card>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
