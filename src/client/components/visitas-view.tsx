/** Visitas: agenda por data, detalhe e cancelamento. */
import { useEffect, useState } from "preact/hooks";
import { api, type Visita, type Prestador, type Solicitacao } from "../api";
import { DateInput, parseDateInput, formatDateInput } from "./date-input";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";
import { statusPill, hojeISO } from "./status";

export function VisitasView() {
  const [data, setData] = useState(hojeISO());
  const [lista, setLista] = useState<Visita[]>([]);
  const [selecionada, setSelecionada] = useState<Visita | null>(null);
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [solicitacoes, setSolicitacoes] = useState<Solicitacao[]>([]);
  const [erro, setErro] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [form, setForm] = useState({
    solicitacao_id: 0, prestador_id: 0, tipo: "tecnica" as "tecnica" | "execucao",
    data: hojeISO(), hora: "09:00",
  });

  async function carregar(d: string) {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ visitas: Visita[] }>("GET", `/api/owner/visitas?data=${d}`);
      setLista(r.visitas);
      const p = await api<{ prestadores: Prestador[] }>("GET", "/api/owner/prestadores");
      setPrestadores(p.prestadores);
      const s = await api<{ solicitacoes: Solicitacao[] }>("GET", "/api/owner/solicitacoes");
      const abertas = s.solicitacoes.filter((x) => !["concluida", "cancelada", "recusada"].includes(x.status));
      setSolicitacoes(abertas);
      setForm((f) => ({
        ...f,
        data: d,
        prestador_id: f.prestador_id || p.prestadores[0]?.id || 0,
        solicitacao_id: f.solicitacao_id || abertas[0]?.id || 0,
      }));
    } catch (e) {
      setLista([]);
      setErro((e as Error).message || "Não foi possível carregar as visitas.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  async function agendar() {
    setErro("");
    setOkMsg("");
    try {
      await api("POST", "/api/owner/visitas", form);
      setOkMsg("Visita agendada.");
      setMostrarForm(false);
      await carregar(data);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function cancelar(id: number) {
    setErro("");
    setOkMsg("");
    try {
      await api("POST", `/api/owner/visitas/${id}/cancelar`);
      setOkMsg("Visita cancelada.");
      setSelecionada(null);
      await carregar(data);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (selecionada) {
    const pill = statusPill(selecionada.status);
    return (
      <div class="screen">
        <BackButton onClick={() => setSelecionada(null)} />
        {erro && <ErrorRetry erro={erro} />}
        {okMsg && <OkBanner>{okMsg}</OkBanner>}
        <h1 class="screen-h1" style={{ marginTop: 16 }}>{selecionada.cliente_name || "Visita"}</h1>
        <span class="pill" style={{ background: pill.bg, color: pill.color, marginTop: 8 }}>{pill.label}</span>
        <p class="muted" style={{ margin: "12px 0 0" }}>
          {selecionada.tipo === "tecnica" ? "Visita técnica" : "Execução"} · {selecionada.start_time}–{selecionada.end_time}
        </p>
        <p class="muted">{selecionada.prestador_name}</p>
        <p class="muted-sm">{selecionada.endereco}</p>
        {selecionada.identifier && <p class="font-mono muted-sm">Pedido {selecionada.identifier}</p>}
        {selecionada.status !== "cancelada" && selecionada.status !== "concluida" && (
          <button type="button" class="btn-secondary" style={{ marginTop: 20 }} onClick={() => cancelar(selecionada.id)}>
            Cancelar visita
          </button>
        )}
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Visitas" subtitle="Agenda técnica e de execução por dia." />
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
      {okMsg && <OkBanner>{okMsg}</OkBanner>}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={3} />}

      {!mostrarForm ? (
        <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={() => setMostrarForm(true)}>
          Agendar visita
        </button>
      ) : (
        <Card>
          <h2 class="section-h" style={{ marginTop: 0 }}>Nova visita</h2>
          {solicitacoes.length === 0 ? (
            <EmptyState title="Sem pedidos abertos" body="Crie ou aprove uma solicitação antes de agendar." />
          ) : (
            <>
              <label class="label" for="visSol">Pedido</label>
              <select id="visSol" class="field" value={form.solicitacao_id} onChange={(e) => setForm({ ...form, solicitacao_id: Number((e.target as HTMLSelectElement).value) })}>
                {solicitacoes.map((s) => (
                  <option key={s.id} value={s.id}>{s.identifier} · {s.cliente_name}</option>
                ))}
              </select>
              <label class="label" for="visPrest" style={{ marginTop: 12 }}>Prestador</label>
              <select id="visPrest" class="field" value={form.prestador_id} onChange={(e) => setForm({ ...form, prestador_id: Number((e.target as HTMLSelectElement).value) })}>
                {prestadores.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <label class="label" for="visTipo" style={{ marginTop: 12 }}>Tipo</label>
              <select id="visTipo" class="field" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: (e.target as HTMLSelectElement).value as "tecnica" | "execucao" })}>
                <option value="tecnica">Visita técnica</option>
                <option value="execucao">Execução</option>
              </select>
              <div class="btn-row" style={{ marginTop: 12 }}>
                <input class="field font-mono" value={form.data} onInput={(e) => setForm({ ...form, data: (e.target as HTMLInputElement).value })} />
                <input class="field font-mono" value={form.hora} onInput={(e) => setForm({ ...form, hora: (e.target as HTMLInputElement).value })} />
              </div>
              <div class="btn-row" style={{ marginTop: 16 }}>
                <button type="button" class="btn-primary" onClick={agendar}>Salvar visita</button>
                <button type="button" class="btn-secondary" onClick={() => setMostrarForm(false)}>Cancelar</button>
              </div>
            </>
          )}
        </Card>
      )}

      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhuma visita neste dia"
          body="Agende uma visita técnica ou de execução a partir de um pedido aberto."
          actionLabel="Agendar visita"
          onAction={() => setMostrarForm(true)}
        />
      )}
      {lista.map((v) => {
        const pill = statusPill(v.status);
        return (
          <Card key={v.id} as="button" onClick={() => setSelecionada(v)}>
            <div class="row-between">
              <p style={{ margin: 0, fontWeight: 600 }}>{v.cliente_name || "Cliente"}</p>
              <span class="font-mono">{v.start_time}</span>
            </div>
            <p class="muted" style={{ margin: "6px 0 0" }}>
              {v.tipo === "tecnica" ? "Técnica" : "Execução"} · {v.prestador_name}
            </p>
            <span class="pill" style={{ background: pill.bg, color: pill.color, marginTop: 8 }}>{pill.label}</span>
          </Card>
        );
      })}
    </div>
  );
}
