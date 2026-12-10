/** Tela Hoje: resumo do dia, visitas, fila WhatsApp e retorno. */
import { useEffect, useState } from "preact/hooks";
import { api, type FilaItem } from "../api";
import { DateInput, parseDateInput, formatDateInput } from "./date-input";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card } from "./ui";
import { hojeISO } from "./status";

type Resumo = {
  total_visitas: number; receita: number; solicitacoes_abertas: number;
  visitas: Array<{
    id: number; identifier: string; tipo: string; start_time: string; end_time: string;
    endereco: string; status: string; prestador_name: string; cliente_name: string; tipo_servico_nome: string;
  }>;
};

type Retorno = Array<{
  cliente_id: number; cliente_name: string; cliente_phone: string;
  dias_sem_visita: number; mensagem: string; whatsapp_link: string; motivo: string;
}>;

export function HojeView() {
  const [data, setData] = useState(hojeISO());
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [fila, setFila] = useState<FilaItem[]>([]);
  const [retorno, setRetorno] = useState<Retorno>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar(d: string) {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<Resumo>("GET", `/api/owner/resumo?data=${d}`);
      setResumo(r);
      const f = await api<{ fila: FilaItem[] }>("GET", "/api/lembretes");
      setFila(f.fila.filter((x) => x.status === "pendente"));
      const ret = await api<{ lista: Retorno }>("GET", "/api/retencao/retorno");
      setRetorno(ret.lista);
    } catch (e) {
      setResumo(null);
      setErro((e as Error).message || "Não foi possível carregar o dia.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  async function marcarEnviado(id: number) {
    try {
      await api("POST", `/api/lembretes/${id}/enviado`);
      await carregar(data);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div class="screen">
      <ScreenTitle title="Hoje" subtitle="Visitas, lembretes e quem precisa voltar." />
      <div style={{ marginBottom: 16 }}>
        <DateInput
          value={formatDateInput(data)}
          onChange={(v) => {
            const iso = parseDateInput(v);
            if (iso) setData(iso);
          }}
        />
      </div>
      {erro && <ErrorRetry erro={erro} onRetry={() => carregar(data)} />}
      {carregando && !resumo && !erro && <Skeleton rows={4} />}
      {resumo && (
        <div class="stat-row">
          <div class="stat-cell">
            <p class="font-mono stat-num">{resumo.total_visitas}</p>
            <p class="stat-label">visitas</p>
          </div>
          <div class="stat-cell">
            <p class="font-mono stat-num">{resumo.solicitacoes_abertas}</p>
            <p class="stat-label">pedidos abertos</p>
          </div>
        </div>
      )}

      <h2 class="section-h">Visitas do dia</h2>
      {resumo && resumo.visitas.length === 0 && (
        <EmptyState
          title="Nenhuma visita neste dia"
          body="Quando você agendar uma visita em um pedido, ela aparece aqui."
        />
      )}
      {resumo?.visitas.map((v) => (
        <Card key={v.id}>
          <div class="row-between">
            <p style={{ margin: 0, fontWeight: 600 }}>{v.cliente_name}</p>
            <span class="font-mono" style={{ fontWeight: 500 }}>{v.start_time}</span>
          </div>
          <p class="muted" style={{ margin: "6px 0 0" }}>
            {v.tipo === "tecnica" ? "Visita técnica" : "Execução"} · {v.tipo_servico_nome} · {v.prestador_name}
          </p>
          <p class="muted-sm" style={{ margin: "4px 0 0" }}>{v.endereco}</p>
        </Card>
      ))}

      <h2 class="section-h">WhatsApp para enviar</h2>
      {fila.length === 0 && !carregando && (
        <EmptyState title="Fila vazia" body="Lembretes e orçamentos prontos para enviar vão aparecer aqui." />
      )}
      {fila.map((f) => (
        <Card key={f.id}>
          <p style={{ margin: 0, fontWeight: 600 }}>{f.cliente_name} · {f.tipo}</p>
          <p class="muted" style={{ margin: "6px 0", whiteSpace: "pre-wrap" }}>{f.mensagem}</p>
          <div class="btn-row">
            {f.whatsapp_link && (
              <a class="btn-primary" style={{ textDecoration: "none", height: 48 }} href={f.whatsapp_link} target="_blank" rel="noreferrer">
                Abrir WhatsApp
              </a>
            )}
            <button type="button" class="btn-secondary" style={{ height: 48 }} onClick={() => marcarEnviado(f.id)}>
              Marquei enviado
            </button>
          </div>
        </Card>
      ))}

      <h2 class="section-h">Hora de voltar</h2>
      {retorno.length === 0 && !carregando && (
        <EmptyState title="Ninguém na lista agora" body="Clientes sem visita há um tempo ou com orçamento parado entram aqui." />
      )}
      {retorno.map((r) => (
        <Card key={r.cliente_id}>
          <p style={{ margin: 0, fontWeight: 600 }}>{r.cliente_name}</p>
          <p class="muted-sm" style={{ margin: "4px 0" }}>
            {r.motivo === "orcamento_parado" ? "Orçamento parado" : `${r.dias_sem_visita} dias sem serviço`}
          </p>
          {r.whatsapp_link && (
            <a class="btn-secondary" style={{ textDecoration: "none", height: 48, marginTop: 8 }} href={r.whatsapp_link} target="_blank" rel="noreferrer">
              Abrir WhatsApp
            </a>
          )}
        </Card>
      ))}
    </div>
  );
}
