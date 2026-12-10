/** Painel do dono: hoje (visitas), solicitações, clientes e caixa. */
import { useEffect, useState } from "preact/hooks";
import { api, getToken, setToken, type Solicitacao, type Cliente, type Prestador, type FilaItem, type Orcamento, type TipoServico } from "./api";
import { LoginView } from "./components/login-view";
import { SettingsView } from "./components/settings-view";
import { MessagesView } from "./components/messages-view";
import { DateInput, parseDateInput, formatDateInput } from "./components/date-input";
import { formatPhoneBR, digitsOnly, isValidPhoneBR, formatBRL as formatMoney } from "../shared/format";

function formatBRL(value: number): string {
  return formatMoney(value ?? 0);
}

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function statusPill(status: string): { bg: string; color: string; border?: string; label: string } {
  switch (status) {
    case "solicitada": return { bg: "#FBF0D9", color: "#78440A", border: "#D6A146", label: "Solicitada" };
    case "orcamento_enviado": return { bg: "#FBF0D9", color: "#78440A", border: "#D6A146", label: "Orçamento enviado" };
    case "aprovada": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Aprovada" };
    case "visita_agendada": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Visita agendada" };
    case "concluida": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Concluída" };
    case "cancelada": return { bg: "#FBE6E4", color: "#8B1D1D", border: "#C8524B", label: "Cancelada" };
    case "recusada": return { bg: "#FBE6E4", color: "#8B1D1D", border: "#C8524B", label: "Recusada" };
    default: return { bg: "#E7E2D7", color: "#4A4640", label: status };
  }
}

function ErrorBox({ erro, onRetry }: { erro: string; onRetry?: () => void }) {
  return (
    <div style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <p style={{ margin: 0 }}>{erro}</p>
      {onRetry && (
        <button class="btn-secondary" style={{ height: 40, marginTop: 10 }} onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

type Aba = "hoje" | "solicitacoes" | "clientes" | "caixa" | "mensagens" | "config";

export function App() {
  const [logado, setLogado] = useState(false);
  const [checando, setChecando] = useState(true);
  const [erroBoot, setErroBoot] = useState("");
  const [aba, setAba] = useState<Aba>("hoje");

  async function checarSessao() {
    setErroBoot("");
    setChecando(true);
    try {
      const token = getToken();
      if (!token) {
        const s = await api<{ hasPin: boolean; accessConfigured?: boolean }>("GET", "/api/owner/status");
        if (!s.hasPin && !s.accessConfigured) setLogado(true);
        else setLogado(false);
      } else {
        setLogado(true);
      }
    } catch (e) {
      setErroBoot((e as Error).message || "Não foi possível abrir o painel.");
      setLogado(false);
    } finally {
      setChecando(false);
    }
  }

  useEffect(() => { checarSessao(); }, []);

  if (checando) return <p style={{ padding: 20, color: "#57534C" }}>Carregando...</p>;
  if (erroBoot && !logado && !getToken()) {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", padding: 20 }}>
        <ErrorBox erro={erroBoot} onRetry={checarSessao} />
        <LoginView onLogin={() => setLogado(true)} />
      </div>
    );
  }
  if (!logado) return <LoginView onLogin={() => setLogado(true)} />;

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px 20px 96px", minHeight: "100dvh" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 24, color: "#12663D" }}>facin</p>
        <div style={{ display: "flex", gap: 8 }}>
          <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setAba("mensagens")}>
            Mensagens
          </button>
          <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setAba("config")}>
            Ajustes
          </button>
          <button
            class="btn-secondary"
            style={{ width: "auto", height: 40, padding: "0 12px" }}
            onClick={() => { setToken(null); setLogado(false); }}
          >
            Sair
          </button>
        </div>
      </header>

      {aba === "hoje" && <Hoje />}
      {aba === "solicitacoes" && <SolicitacoesTab />}
      {aba === "clientes" && <ClientesTab />}
      {aba === "caixa" && <CaixaTab />}
      {aba === "mensagens" && <MessagesView />}
      {aba === "config" && <SettingsView />}

      <nav
        style={{
          position: "fixed", left: 0, right: 0, bottom: 0, background: "#FAF8F4",
          borderTop: "1px solid #D4CEC2", display: "flex", zIndex: 10, height: 64,
        }}
      >
        {([
          ["hoje", "Hoje"],
          ["solicitacoes", "Pedidos"],
          ["clientes", "Clientes"],
          ["caixa", "Caixa"],
        ] as [Aba, string][]).map(([t, label]) => (
          <button
            key={t}
            style={{
              flex: 1, height: 64, border: "none", cursor: "pointer", minWidth: 48,
              background: "none", color: aba === t ? "#12663D" : "#57534C",
              fontWeight: aba === t ? 700 : 500, fontSize: 14, fontFamily: "inherit",
            }}
            onClick={() => setAba(t)}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Hoje() {
  const [data, setData] = useState(hojeISO());
  const [resumo, setResumo] = useState<null | {
    total_visitas: number; receita: number; solicitacoes_abertas: number;
    visitas: Array<{
      id: number; identifier: string; tipo: string; start_time: string; end_time: string;
      endereco: string; status: string; prestador_name: string; cliente_name: string; tipo_servico_nome: string;
    }>;
  }>(null);
  const [fila, setFila] = useState<FilaItem[]>([]);
  const [retorno, setRetorno] = useState<Array<{
    cliente_id: number; cliente_name: string; cliente_phone: string;
    dias_sem_visita: number; mensagem: string; whatsapp_link: string; motivo: string;
  }>>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar(d: string) {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<NonNullable<typeof resumo>>("GET", `/api/owner/resumo?data=${d}`);
      setResumo(r);
      const f = await api<{ fila: FilaItem[] }>("GET", "/api/lembretes");
      setFila(f.fila.filter((x) => x.status === "pendente"));
      const ret = await api<{ lista: typeof retorno }>("GET", "/api/retencao/retorno");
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
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Dia organizado</h1>
      <div style={{ marginBottom: 16 }}>
        <DateInput
          value={formatDateInput(data)}
          onChange={(v) => {
            const iso = parseDateInput(v);
            if (iso) setData(iso);
          }}
        />
      </div>
      {erro && <ErrorBox erro={erro} onRetry={() => carregar(data)} />}
      {carregando && !resumo && !erro && <p style={{ color: "#57534C" }}>Carregando...</p>}
      {resumo && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <div style={{ flex: 1, textAlign: "center", padding: 12, background: "#FAF8F4", borderRadius: 12, border: "1px solid #D4CEC2" }}>
            <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{resumo.total_visitas}</p>
            <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>visitas</p>
          </div>
          <div style={{ flex: 1, textAlign: "center", padding: 12, background: "#FAF8F4", borderRadius: 12, border: "1px solid #D4CEC2" }}>
            <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{resumo.solicitacoes_abertas}</p>
            <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>pedidos abertos</p>
          </div>
        </div>
      )}

      <h2 style={{ fontSize: 19, margin: "20px 0 12px" }}>Visitas do dia</h2>
      {resumo?.visitas.length === 0 && <p style={{ color: "#57534C" }}>Nenhuma visita neste dia.</p>}
      {resumo?.visitas.map((v) => (
        <div key={v.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{v.cliente_name}</p>
            <span class="font-mono" style={{ fontWeight: 500 }}>{v.start_time}</span>
          </div>
          <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 14 }}>
            {v.tipo === "tecnica" ? "Visita técnica" : "Execução"} · {v.tipo_servico_nome} · {v.prestador_name}
          </p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 13 }}>{v.endereco}</p>
        </div>
      ))}

      <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>WhatsApp para enviar</h2>
      {fila.length === 0 && <p style={{ color: "#57534C" }}>Fila vazia.</p>}
      {fila.map((f) => (
        <div key={f.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{f.cliente_name} · {f.tipo}</p>
          <p style={{ margin: "6px 0", color: "#4A4640", fontSize: 14, whiteSpace: "pre-wrap" }}>{f.mensagem}</p>
          <div style={{ display: "flex", gap: 8 }}>
            {f.whatsapp_link && (
              <a class="btn-primary" style={{ textDecoration: "none", height: 40 }} href={f.whatsapp_link} target="_blank" rel="noreferrer">
                Abrir WhatsApp
              </a>
            )}
            <button class="btn-secondary" style={{ height: 40 }} onClick={() => marcarEnviado(f.id)}>Marquei enviado</button>
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Hora de voltar</h2>
      {retorno.length === 0 && <p style={{ color: "#57534C" }}>Ninguém na lista agora.</p>}
      {retorno.map((r) => (
        <div key={r.cliente_id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{r.cliente_name}</p>
          <p style={{ margin: "4px 0", color: "#57534C", fontSize: 13 }}>
            {r.motivo === "orcamento_parado" ? "Orçamento parado" : `${r.dias_sem_visita} dias sem serviço`}
          </p>
          {r.whatsapp_link && (
            <a class="btn-secondary" style={{ textDecoration: "none", height: 40, marginTop: 8 }} href={r.whatsapp_link} target="_blank" rel="noreferrer">
              Abrir WhatsApp
            </a>
          )}
        </div>
      ))}
    </div>
  );
}

function SolicitacoesTab() {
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
      <div>
        <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => { setSelecionada(null); setDetalhe(null); setOkMsg(""); }}>
          Voltar
        </button>
        {erro && <ErrorBox erro={erro} />}
        {okMsg && <p style={{ color: "#0D4F2F", background: "#E3F1EA", borderRadius: 12, padding: 12, marginTop: 12 }}>{okMsg}</p>}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 16 }}>
          <h1 style={{ fontSize: 24, margin: 0 }} class="font-mono">{detalhe.identifier}</h1>
          <span class="pill" style={{ background: pill.bg, color: pill.color, border: pill.border ? `1px solid ${pill.border}` : undefined }}>{pill.label}</span>
        </div>
        <p style={{ margin: "8px 0 0", fontWeight: 600 }}>{detalhe.cliente_name}</p>
        <p style={{ margin: "4px 0 0", color: "#4A4640", fontSize: 14 }}>{detalhe.tipo_servico_nome}</p>
        <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{detalhe.endereco}</p>
        <p style={{ margin: "8px 0 0", color: "#4A4640", fontSize: 14 }}>{detalhe.descricao_problema}</p>
        {dataVisita && (
          <p style={{ margin: "8px 0 0", color: "#4A4640", fontSize: 14 }}>
            Próxima visita: {dataVisita}
          </p>
        )}
        {detalhe.taxa_visita_cobrada > 0 && (
          <p style={{ margin: "8px 0 0", color: "#57534C", fontSize: 13 }}>
            Taxa de visita cobrada: {formatBRL(detalhe.taxa_visita_cobrada)}
            {detalhe.taxa_visita_abatida > 0 ? ` · abatida ${formatBRL(detalhe.taxa_visita_abatida)}` : ""}
          </p>
        )}
        {detalhe.total > 0 && (
          <p class="font-mono" style={{ margin: "8px 0 0", fontWeight: 700, fontSize: 19 }}>{formatBRL(detalhe.total)}</p>
        )}

        <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Orçamento</h2>
        {detalhe.orcamentos?.map((o) => (
          <div key={o.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
            <p style={{ margin: 0, fontWeight: 600 }}>
              {formatBRL(o.total)}
              {o.taxa_visita_abatimento > 0 ? ` (abatimento ${formatBRL(o.taxa_visita_abatimento)})` : ""}
            </p>
            <p style={{ margin: "4px 0", color: "#57534C", fontSize: 13 }}>
              Status: {o.status} · válido até {o.validade_ate.split("-").reverse().join("/")}
            </p>
            {o.status === "enviado" && (
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button class="btn-primary" style={{ height: 40 }} onClick={() => responder(o.id, "aprovado")}>Aprovado</button>
                <button class="btn-secondary" style={{ height: 40 }} onClick={() => responder(o.id, "recusado")}>Recusado</button>
              </div>
            )}
          </div>
        ))}
        {["solicitada", "orcamento_enviado"].includes(detalhe.status) && (
          <div style={{ marginTop: 12 }}>
            <label class="label" for="itemDesc">Item</label>
            <input id="itemDesc" class="field" value={itemDesc} onInput={(e) => setItemDesc((e.target as HTMLInputElement).value)} placeholder="Descrição do item" />
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input class="field font-mono" type="number" value={itemQtd} onInput={(e) => setItemQtd(Number((e.target as HTMLInputElement).value))} />
              <input class="field font-mono" type="number" value={itemValor} onInput={(e) => setItemValor(Number((e.target as HTMLInputElement).value))} />
            </div>
            <select class="field" style={{ marginTop: 8 }} value={itemTipo} onChange={(e) => setItemTipo((e.target as HTMLSelectElement).value as "mao_de_obra" | "material")}>
              <option value="mao_de_obra">Mão de obra</option>
              <option value="material">Material</option>
            </select>
            <button class="btn-primary" style={{ marginTop: 12 }} onClick={criarOrcamento}>Criar e enviar orçamento</button>
            {waLink && (
              <a class="btn-secondary" style={{ textDecoration: "none", marginTop: 8 }} href={waLink} target="_blank" rel="noreferrer">
                Abrir WhatsApp do orçamento
              </a>
            )}
          </div>
        )}

        <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Agenda de visita</h2>
        {detalhe.visitas?.map((v) => (
          <p key={v.id} style={{ margin: "0 0 8px", color: "#4A4640", fontSize: 14 }}>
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
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input class="field font-mono" value={visitaData} onInput={(e) => setVisitaData((e.target as HTMLInputElement).value)} />
              <input class="field font-mono" value={visitaHora} onInput={(e) => setVisitaHora((e.target as HTMLInputElement).value)} />
            </div>
            <button class="btn-secondary" style={{ marginTop: 12 }} onClick={agendarVisita}>Agendar visita</button>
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
            <button class="btn-primary" style={{ marginTop: 12 }} onClick={() => mudarStatus("concluida")}>Concluir serviço</button>
          </div>
        )}
        {!["concluida", "cancelada", "recusada"].includes(detalhe.status) && (
          <button class="btn-secondary" style={{ marginTop: 12 }} onClick={() => mudarStatus("cancelada")}>Cancelar pedido</button>
        )}
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Solicitações</h1>
      {erro && <ErrorBox erro={erro} onRetry={carregar} />}
      {okMsg && <p style={{ color: "#0D4F2F", background: "#E3F1EA", borderRadius: 12, padding: 12 }}>{okMsg}</p>}
      {carregando && lista.length === 0 && !erro && <p style={{ color: "#57534C" }}>Carregando...</p>}

      <div style={{ marginBottom: 24, paddingBottom: 20, borderBottom: "1px solid #D4CEC2" }}>
        <h2 style={{ fontSize: 19, margin: "0 0 12px" }}>Novo pedido</h2>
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
        <button
          class="btn-primary"
          style={{ marginTop: 16 }}
          disabled={criando || nova.nome.trim().length < 2 || !isValidPhoneBR(digitsOnly(nova.telefone))}
          onClick={criarSolicitacao}
        >
          {criando ? "Criando..." : "Criar solicitação"}
        </button>
      </div>

      {lista.length === 0 && !carregando && <p style={{ color: "#57534C" }}>Nenhum pedido ainda.</p>}
      {lista.map((s) => {
        const pill = statusPill(s.status);
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => abrir(s.id)}
            style={{
              display: "block", width: "100%", textAlign: "left", marginBottom: 10,
              padding: 16, borderRadius: 12, border: "1px solid #D4CEC2", background: "#FAF8F4",
              cursor: "pointer", fontFamily: "inherit",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <p style={{ margin: 0, fontWeight: 600 }} class="font-mono">{s.identifier}</p>
              <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
            </div>
            <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 14 }}>
              {s.cliente_name} · {s.tipo_servico_nome}
            </p>
          </button>
        );
      })}
    </div>
  );
}

function ClientesTab() {
  const [lista, setLista] = useState<Cliente[]>([]);
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [historico, setHistorico] = useState<Solicitacao[]>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ clientes: Cliente[] }>("GET", "/api/owner/clientes");
      setLista(r.clientes);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os clientes.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function abrir(id: number) {
    setSelecionado(id);
    try {
      const r = await api<{ solicitacoes: Solicitacao[] }>("GET", `/api/owner/solicitacoes?cliente_id=${id}`);
      setHistorico(r.solicitacoes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function toggleOptOut(c: Cliente) {
    try {
      await api("POST", `/api/owner/clientes/${c.id}/opt-out`, {
        nao_receber_whatsapp: !(c.nao_receber_whatsapp === 1),
      });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (selecionado) {
    const c = lista.find((x) => x.id === selecionado);
    return (
      <div>
        <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setSelecionado(null)}>
          Voltar
        </button>
        {erro && <ErrorBox erro={erro} />}
        <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>{c?.name}</h1>
        <p style={{ margin: 0, color: "#4A4640" }} class="font-mono">{c?.phone}</p>
        <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{c?.endereco_padrao}</p>
        {c && (
          <button class="btn-secondary" style={{ marginTop: 12, height: 40 }} onClick={() => toggleOptOut(c)}>
            {c.nao_receber_whatsapp === 1 ? "Reativar WhatsApp" : "Opt-out WhatsApp"}
          </button>
        )}
        <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Histórico</h2>
        {historico.map((s) => (
          <div key={s.id} style={{ marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid #D4CEC2" }}>
            <p style={{ margin: 0, fontWeight: 600 }} class="font-mono">{s.identifier}</p>
            <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{s.tipo_servico_nome} · {statusPill(s.status).label}</p>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Clientes</h1>
      {erro && <ErrorBox erro={erro} onRetry={carregar} />}
      {carregando && lista.length === 0 && !erro && <p style={{ color: "#57534C" }}>Carregando...</p>}
      {!carregando && lista.length === 0 && !erro && <p style={{ color: "#57534C" }}>Nenhum cliente ainda.</p>}
      {lista.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => abrir(c.id)}
          style={{
            display: "block", width: "100%", textAlign: "left", marginBottom: 10,
            padding: 16, borderRadius: 12, border: "1px solid #D4CEC2", background: "#FAF8F4",
            cursor: "pointer", fontFamily: "inherit",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>{c.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }} class="font-mono">{c.phone}</p>
        </button>
      ))}
    </div>
  );
}

function CaixaTab() {
  const [data, setData] = useState(hojeISO());
  const [caixa, setCaixa] = useState<null | {
    total: number; por_forma: Record<string, number>;
    por_prestador: Array<{ prestador_name: string; total: number; visitas: number }>;
    servicos: number; taxas_visita: number; sinais: number;
  }>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar(d: string) {
    setErro("");
    setCarregando(true);
    try {
      const c = await api<NonNullable<typeof caixa>>("GET", `/api/owner/caixa?data=${d}`);
      setCaixa(c);
    } catch (e) {
      setCaixa(null);
      setErro((e as Error).message || "Não foi possível carregar o caixa.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Caixa do dia</h1>
      <DateInput
        value={formatDateInput(data)}
        onChange={(v) => {
          const iso = parseDateInput(v);
          if (iso) setData(iso);
        }}
      />
      {erro && <ErrorBox erro={erro} onRetry={() => carregar(data)} />}
      {carregando && !caixa && !erro && <p style={{ color: "#57534C" }}>Carregando...</p>}
      {caixa && (
        <>
          <p class="font-mono" style={{ fontSize: 32, fontWeight: 700, margin: "20px 0 4px" }}>{formatBRL(caixa.total)}</p>
          <p style={{ color: "#57534C", fontSize: 14, margin: 0 }}>
            {caixa.servicos} serviços · {formatBRL(caixa.taxas_visita)} em taxas · {formatBRL(caixa.sinais)} em sinais
          </p>
          <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Por forma</h2>
          {Object.entries(caixa.por_forma).map(([forma, valor]) => (
            <div key={forma} style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span>{forma}</span>
              <span class="font-mono" style={{ fontWeight: 600 }}>{formatBRL(valor)}</span>
            </div>
          ))}
          <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Por técnico</h2>
          {caixa.por_prestador.length === 0 && <p style={{ color: "#57534C" }}>Sem lançamentos por técnico.</p>}
          {caixa.por_prestador.map((p) => (
            <div key={p.prestador_name} style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span>{p.prestador_name} ({p.visitas})</span>
              <span class="font-mono" style={{ fontWeight: 600 }}>{formatBRL(p.total)}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
