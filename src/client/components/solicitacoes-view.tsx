/** Solicitações: lista, criação, detalhe com orçamento e visita. */
import { useEffect, useState } from "preact/hooks";
import { api, type Solicitacao, type Prestador, type Orcamento, type TipoServico } from "../api";
import { formatPhoneBR, digitsOnly, isValidPhoneBR, formatBRL as formatMoney } from "../../shared/format";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";
import { statusPill, hojeISO } from "./status";

function formatBRL(value: number): string {
  return formatMoney(value ?? 0);
}

export function SolicitacoesView() {
  const [lista, setLista] = useState<Solicitacao[]>([]);
  const [tipos, setTipos] = useState<TipoServico[]>([]);
  const [selecionada, setSelecionada] = useState<number | null>(null);
  const [detalhe, setDetalhe] = useState<null | (Solicitacao & {
    orcamentos: Orcamento[];
    visitas: Array<{ id: number; tipo: string; scheduled_date: string; start_time: string; prestador_name: string }>;
  })>(null);
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [erro, setErro] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [criando, setCriando] = useState(false);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [nova, setNova] = useState({
    nome: "", telefone: "", email: "", tipo_servico_id: 0, endereco: "", descricao_problema: "",
  });
  const [forma, setForma] = useState("pix");
  const [itemDesc, setItemDesc] = useState("Mão de obra");
  const [itemQtd, setItemQtd] = useState(1);
  const [itemValor, setItemValor] = useState(150);
  const [itemTipo, setItemTipo] = useState<"mao_de_obra" | "material">("mao_de_obra");
  const [visitaPrestador, setVisitaPrestador] = useState(0);
  const [visitaData, setVisitaData] = useState(hojeISO());
  const [visitaHora, setVisitaHora] = useState("09:00");
  const [visitaTipo, setVisitaTipo] = useState<"tecnica" | "execucao">("tecnica");
  const [waLink, setWaLink] = useState("");

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ solicitacoes: Solicitacao[] }>("GET", "/api/owner/solicitacoes");
      setLista(r.solicitacoes);
      const p = await api<{ prestadores: Prestador[] }>("GET", "/api/owner/prestadores");
      setPrestadores(p.prestadores);
      if (p.prestadores[0]) setVisitaPrestador(p.prestadores[0].id);
      const t = await api<{ tipos: TipoServico[] }>("GET", "/api/public/tipos-servico");
      setTipos(t.tipos);
      if (t.tipos[0] && !nova.tipo_servico_id) {
        setNova((n) => ({ ...n, tipo_servico_id: t.tipos[0].id }));
      }
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar as solicitações.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function criarSolicitacao() {
    setErro("");
    setOkMsg("");
    setCriando(true);
    try {
      const res = await api<{ id: number; identifier: string }>("POST", "/api/owner/solicitacoes", {
        ...nova,
        telefone: digitsOnly(nova.telefone),
      });
      setOkMsg(`Pedido ${res.identifier} criado.`);
      setNova({
        nome: "", telefone: "", email: "",
        tipo_servico_id: tipos[0]?.id ?? 0, endereco: "", descricao_problema: "",
      });
      setMostrarForm(false);
      await carregar();
      await abrir(res.id);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível criar o pedido.");
    } finally {
      setCriando(false);
    }
  }

  async function abrir(id: number) {
    setSelecionada(id);
    setWaLink("");
    setErro("");
    try {
      const d = await api<NonNullable<typeof detalhe>>("GET", `/api/owner/solicitacoes/${id}`);
      setDetalhe(d);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function mudarStatus(status: string) {
    if (!selecionada) return;
    setErro("");
    setOkMsg("");
    try {
      const body: Record<string, unknown> = { status };
      if (status === "concluida") body.forma_pagamento = forma;
      await api("PATCH", `/api/owner/solicitacoes/${selecionada}/status`, body);
      setOkMsg(status === "cancelada" ? "Pedido cancelado." : status === "concluida" ? "Serviço concluído." : "Status atualizado.");
      await abrir(selecionada);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function criarOrcamento() {
    if (!selecionada) return;
    setErro("");
    setOkMsg("");
    try {
      const r = await api<{ orcamento: Orcamento }>("POST", "/api/owner/orcamentos", {
        solicitacao_id: selecionada,
        itens: [{ descricao: itemDesc, quantidade: itemQtd, valor_unitario: itemValor, tipo: itemTipo }],
      });
      const env = await api<{ whatsapp_link: string }>("POST", `/api/owner/orcamentos/${r.orcamento.id}/enviar`);
      setWaLink(env.whatsapp_link || "");
      setOkMsg(`Orçamento de ${formatBRL(r.orcamento.total)} enviado.`);
      await abrir(selecionada);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function responder(orcamentoId: number, resposta: "aprovado" | "recusado") {
    setErro("");
    try {
      await api("POST", `/api/owner/orcamentos/${orcamentoId}/responder`, {
        resposta, pedir_sinal: resposta === "aprovado",
      });
      if (selecionada) await abrir(selecionada);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function agendarVisita() {
    if (!selecionada) return;
    setErro("");
    setOkMsg("");
    try {
      await api("POST", "/api/owner/visitas", {
        solicitacao_id: selecionada,
        prestador_id: visitaPrestador,
        tipo: visitaTipo,
        data: visitaData,
        hora: visitaHora,
      });
      setOkMsg("Visita agendada.");
      await abrir(selecionada);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (detalhe && selecionada) {
    const pill = statusPill(detalhe.status);
    const dataVisita = detalhe.visitas?.[0]
      ? `${detalhe.visitas[0].scheduled_date.split("-").reverse().join("/")} às ${detalhe.visitas[0].start_time}`
      : "";
    return (
      <div class="screen">
        <BackButton onClick={() => { setSelecionada(null); setDetalhe(null); setOkMsg(""); }} />
        {erro && <ErrorRetry erro={erro} />}
        {okMsg && <OkBanner>{okMsg}</OkBanner>}
        <div class="row-between" style={{ marginTop: 16 }}>
          <h1 class="font-mono screen-h1">{detalhe.identifier}</h1>
          <span class="pill" style={{ background: pill.bg, color: pill.color, border: pill.border ? `1px solid ${pill.border}` : undefined }}>{pill.label}</span>
        </div>
        <p style={{ margin: "8px 0 0", fontWeight: 600 }}>{detalhe.cliente_name}</p>
        <p class="muted" style={{ margin: "4px 0 0" }}>{detalhe.tipo_servico_nome}</p>
        <p class="muted-sm" style={{ margin: "4px 0 0" }}>{detalhe.endereco}</p>
        <p class="muted" style={{ margin: "8px 0 0" }}>{detalhe.descricao_problema}</p>
        {dataVisita && <p class="muted" style={{ margin: "8px 0 0" }}>Próxima visita: {dataVisita}</p>}
        {detalhe.taxa_visita_cobrada > 0 && (
          <p class="muted-sm" style={{ margin: "8px 0 0" }}>
            Taxa de visita cobrada: {formatBRL(detalhe.taxa_visita_cobrada)}
            {detalhe.taxa_visita_abatida > 0 ? ` · abatida ${formatBRL(detalhe.taxa_visita_abatida)}` : ""}
          </p>
        )}
        {detalhe.total > 0 && (
          <p class="font-mono" style={{ margin: "8px 0 0", fontWeight: 700, fontSize: 19 }}>{formatBRL(detalhe.total)}</p>
        )}

        <h2 class="section-h">Orçamento</h2>
        {detalhe.orcamentos?.map((o) => (
          <Card key={o.id}>
            <p style={{ margin: 0, fontWeight: 600 }}>
              {formatBRL(o.total)}
              {o.taxa_visita_abatimento > 0 ? ` (abatimento ${formatBRL(o.taxa_visita_abatimento)})` : ""}
            </p>
            <p class="muted-sm" style={{ margin: "4px 0" }}>
              Status: {statusPill(o.status).label} · válido até {o.validade_ate.split("-").reverse().join("/")}
            </p>
            {o.status === "enviado" && (
              <div class="btn-row" style={{ marginTop: 8 }}>
                <button type="button" class="btn-primary" style={{ height: 48 }} onClick={() => responder(o.id, "aprovado")}>Aprovado</button>
                <button type="button" class="btn-secondary" style={{ height: 48 }} onClick={() => responder(o.id, "recusado")}>Recusado</button>
              </div>
            )}
          </Card>
        ))}
        {["solicitada", "orcamento_enviado"].includes(detalhe.status) && (
          <div style={{ marginTop: 12 }}>
            <label class="label" for="itemDesc">Item</label>
            <input id="itemDesc" class="field" value={itemDesc} onInput={(e) => setItemDesc((e.target as HTMLInputElement).value)} placeholder="Descrição do item" />
            <div class="btn-row" style={{ marginTop: 8 }}>
              <input class="field font-mono" type="number" value={itemQtd} onInput={(e) => setItemQtd(Number((e.target as HTMLInputElement).value))} />
              <input class="field font-mono" type="number" value={itemValor} onInput={(e) => setItemValor(Number((e.target as HTMLInputElement).value))} />
            </div>
            <select class="field" style={{ marginTop: 8 }} value={itemTipo} onChange={(e) => setItemTipo((e.target as HTMLSelectElement).value as "mao_de_obra" | "material")}>
              <option value="mao_de_obra">Mão de obra</option>
              <option value="material">Material</option>
            </select>
            <button type="button" class="btn-primary" style={{ marginTop: 12 }} onClick={criarOrcamento}>Criar e enviar orçamento</button>
            {waLink && (
              <a class="btn-secondary" style={{ textDecoration: "none", marginTop: 8 }} href={waLink} target="_blank" rel="noreferrer">
                Abrir WhatsApp do orçamento
              </a>
            )}
          </div>
        )}

        <h2 class="section-h">Agenda de visita</h2>
        {detalhe.visitas?.map((v) => (
          <p key={v.id} class="muted" style={{ margin: "0 0 8px" }}>
            {v.tipo === "tecnica" ? "Técnica" : "Execução"} · {v.scheduled_date.split("-").reverse().join("/")} às {v.start_time} · {v.prestador_name}
          </p>
        ))}
        {!["concluida", "cancelada", "recusada"].includes(detalhe.status) && (
          <div>
            <select class="field" value={visitaTipo} onChange={(e) => setVisitaTipo((e.target as HTMLSelectElement).value as "tecnica" | "execucao")}>
              <option value="tecnica">Visita técnica</option>
              <option value="execucao">Visita de execução</option>
            </select>
            <select class="field" style={{ marginTop: 8 }} value={visitaPrestador} onChange={(e) => setVisitaPrestador(Number((e.target as HTMLSelectElement).value))}>
              {prestadores.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div class="btn-row" style={{ marginTop: 8 }}>
              <input class="field font-mono" value={visitaData} onInput={(e) => setVisitaData((e.target as HTMLInputElement).value)} />
              <input class="field font-mono" value={visitaHora} onInput={(e) => setVisitaHora((e.target as HTMLInputElement).value)} />
            </div>
            <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={agendarVisita}>Agendar visita</button>
          </div>
        )}

        {detalhe.status === "visita_agendada" && (
          <div style={{ marginTop: 24 }}>
            <label class="label" for="forma">Forma de pagamento</label>
            <select id="forma" class="field" value={forma} onChange={(e) => setForma((e.target as HTMLSelectElement).value)}>
              <option value="pix">Pix</option>
              <option value="dinheiro">Dinheiro</option>
              <option value="cartao">Cartão</option>
            </select>
            <button type="button" class="btn-primary" style={{ marginTop: 12 }} onClick={() => mudarStatus("concluida")}>Concluir serviço</button>
          </div>
        )}
        {!["concluida", "cancelada", "recusada"].includes(detalhe.status) && (
          <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={() => mudarStatus("cancelada")}>Cancelar pedido</button>
        )}
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Solicitações" subtitle="Pedidos de serviço, do pedido ao fechamento." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {okMsg && <OkBanner>{okMsg}</OkBanner>}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={4} />}

      {!mostrarForm ? (
        <button type="button" class="btn-primary" style={{ marginBottom: 20 }} onClick={() => setMostrarForm(true)}>
          Nova solicitação
        </button>
      ) : (
        <Card>
          <h2 class="section-h" style={{ marginTop: 0 }}>Novo pedido</h2>
          <label class="label" for="novoNome">Nome do cliente</label>
          <input id="novoNome" class="field" value={nova.nome} onInput={(e) => setNova({ ...nova, nome: (e.target as HTMLInputElement).value })} placeholder="Nome completo" />
          <label class="label" for="novoTel" style={{ marginTop: 12 }}>Telefone com DDD</label>
          <input
            id="novoTel"
            class="field"
            value={nova.telefone}
            onInput={(e) => setNova({ ...nova, telefone: formatPhoneBR((e.target as HTMLInputElement).value) })}
            placeholder="(81) 99999-0000"
            inputMode="tel"
          />
          <label class="label" for="novoTipo" style={{ marginTop: 12 }}>Tipo de serviço</label>
          <select
            id="novoTipo"
            class="field"
            value={nova.tipo_servico_id}
            onChange={(e) => setNova({ ...nova, tipo_servico_id: Number((e.target as HTMLSelectElement).value) })}
          >
            {tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select>
          <label class="label" for="novoEnd" style={{ marginTop: 12 }}>Endereço</label>
          <input id="novoEnd" class="field" value={nova.endereco} onInput={(e) => setNova({ ...nova, endereco: (e.target as HTMLInputElement).value })} placeholder="Rua, número, bairro" />
          <label class="label" for="novoDesc" style={{ marginTop: 12 }}>Problema</label>
          <input id="novoDesc" class="field" value={nova.descricao_problema} onInput={(e) => setNova({ ...nova, descricao_problema: (e.target as HTMLInputElement).value })} placeholder="Descreva o problema" />
          <div class="btn-row" style={{ marginTop: 16 }}>
            <button
              type="button"
              class="btn-primary"
              disabled={criando || nova.nome.trim().length < 2 || !isValidPhoneBR(digitsOnly(nova.telefone))}
              onClick={criarSolicitacao}
            >
              {criando ? "Criando..." : "Criar solicitação"}
            </button>
            <button type="button" class="btn-secondary" onClick={() => setMostrarForm(false)}>Cancelar</button>
          </div>
        </Card>
      )}

      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhum pedido ainda"
          body="Crie uma solicitação ou compartilhe o link público para o cliente pedir sozinho."
          actionLabel="Nova solicitação"
          onAction={() => setMostrarForm(true)}
        />
      )}
      {lista.map((s) => {
        const pill = statusPill(s.status);
        return (
          <Card key={s.id} as="button" onClick={() => abrir(s.id)}>
            <div class="row-between">
              <p style={{ margin: 0, fontWeight: 600 }} class="font-mono">{s.identifier}</p>
              <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
            </div>
            <p class="muted" style={{ margin: "6px 0 0" }}>
              {s.cliente_name} · {s.tipo_servico_nome}
            </p>
          </Card>
        );
      })}
    </div>
  );
}
