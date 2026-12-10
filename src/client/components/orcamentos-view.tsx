/** Orçamentos: lista própria, detalhe com itens e ações. */
import { useEffect, useState } from "preact/hooks";
import { api, type Orcamento, type Solicitacao } from "../api";
import { formatBRL as formatMoney } from "../../shared/format";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";
import { statusPill } from "./status";

function formatBRL(value: number): string {
  return formatMoney(value ?? 0);
}

type OrcamentoDetalhe = Orcamento & {
  itens?: Array<{ id: number; descricao: string; quantidade: number; valor_unitario: number; tipo: string }>;
};

export function OrcamentosView() {
  const [lista, setLista] = useState<Orcamento[]>([]);
  const [solMap, setSolMap] = useState<Record<number, Solicitacao>>({});
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [detalhe, setDetalhe] = useState<OrcamentoDetalhe | null>(null);
  const [erro, setErro] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [waLink, setWaLink] = useState("");

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ orcamentos: Orcamento[] }>("GET", "/api/owner/orcamentos");
      setLista(r.orcamentos);
      const s = await api<{ solicitacoes: Solicitacao[] }>("GET", "/api/owner/solicitacoes");
      const map: Record<number, Solicitacao> = {};
      for (const sol of s.solicitacoes) map[sol.id] = sol;
      setSolMap(map);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os orçamentos.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function abrir(id: number) {
    setSelecionado(id);
    setWaLink("");
    setErro("");
    try {
      const d = await api<OrcamentoDetalhe>("GET", `/api/owner/orcamentos/${id}`);
      setDetalhe(d);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function enviar(id: number) {
    setErro("");
    setOkMsg("");
    try {
      const env = await api<{ whatsapp_link: string }>("POST", `/api/owner/orcamentos/${id}/enviar`);
      setWaLink(env.whatsapp_link || "");
      setOkMsg("Orçamento enviado.");
      await abrir(id);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function responder(id: number, resposta: "aprovado" | "recusado") {
    setErro("");
    setOkMsg("");
    try {
      await api("POST", `/api/owner/orcamentos/${id}/responder`, {
        resposta, pedir_sinal: resposta === "aprovado",
      });
      setOkMsg(resposta === "aprovado" ? "Orçamento aprovado." : "Orçamento recusado.");
      await abrir(id);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (selecionado && detalhe) {
    const sol = solMap[detalhe.solicitacao_id];
    const pill = statusPill(detalhe.status);
    return (
      <div class="screen">
        <BackButton onClick={() => { setSelecionado(null); setDetalhe(null); setOkMsg(""); }} />
        {erro && <ErrorRetry erro={erro} />}
        {okMsg && <OkBanner>{okMsg}</OkBanner>}
        <div class="row-between" style={{ marginTop: 16 }}>
          <h1 class="screen-h1">Orçamento</h1>
          <span class="pill" style={{ background: pill.bg, color: pill.color, border: pill.border ? `1px solid ${pill.border}` : undefined }}>{pill.label}</span>
        </div>
        <p class="font-mono" style={{ margin: "8px 0 0", fontWeight: 700, fontSize: 24 }}>{formatBRL(detalhe.total)}</p>
        {detalhe.taxa_visita_abatimento > 0 && (
          <p class="muted-sm">Abatimento da taxa: {formatBRL(detalhe.taxa_visita_abatimento)}</p>
        )}
        <p class="muted" style={{ margin: "8px 0 0" }}>
          Pedido {sol?.identifier ?? detalhe.solicitacao_id}
          {sol?.cliente_name ? ` · ${sol.cliente_name}` : ""}
        </p>
        <p class="muted-sm">Válido até {detalhe.validade_ate.split("-").reverse().join("/")}</p>

        <h2 class="section-h">Itens</h2>
        {(detalhe.itens ?? []).length === 0 && (
          <EmptyState title="Sem itens" body="Este orçamento não tem itens cadastrados." />
        )}
        {(detalhe.itens ?? []).map((i) => (
          <Card key={i.id}>
            <p style={{ margin: 0, fontWeight: 600 }}>{i.descricao}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>
              {i.quantidade} × {formatBRL(i.valor_unitario)} · {i.tipo === "material" ? "Material" : "Mão de obra"}
            </p>
          </Card>
        ))}

        {(detalhe.status === "rascunho" || detalhe.status === "enviado") && (
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} onClick={() => enviar(detalhe.id)}>
            {detalhe.status === "enviado" ? "Reenviar orçamento" : "Enviar orçamento"}
          </button>
        )}
        {waLink && (
          <a class="btn-secondary" style={{ textDecoration: "none", marginTop: 8 }} href={waLink} target="_blank" rel="noreferrer">
            Abrir WhatsApp
          </a>
        )}
        {detalhe.status === "enviado" && (
          <div class="btn-row" style={{ marginTop: 12 }}>
            <button type="button" class="btn-primary" style={{ height: 48 }} onClick={() => responder(detalhe.id, "aprovado")}>Aprovado</button>
            <button type="button" class="btn-secondary" style={{ height: 48 }} onClick={() => responder(detalhe.id, "recusado")}>Recusado</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Orçamentos" subtitle="Todos os orçamentos enviados e em rascunho." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={4} />}
      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhum orçamento ainda"
          body="Abra uma solicitação e toque em Criar e enviar orçamento. Eles passam a aparecer aqui."
        />
      )}
      {lista.map((o) => {
        const pill = statusPill(o.status);
        const sol = solMap[o.solicitacao_id];
        return (
          <Card key={o.id} as="button" onClick={() => abrir(o.id)}>
            <div class="row-between">
              <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(o.total)}</p>
              <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
            </div>
            <p class="muted" style={{ margin: "6px 0 0" }}>
              {sol?.identifier ?? `Pedido #${o.solicitacao_id}`}
              {sol?.cliente_name ? ` · ${sol.cliente_name}` : ""}
            </p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>
              Válido até {o.validade_ate.split("-").reverse().join("/")}
            </p>
          </Card>
        );
      })}
    </div>
  );
}
