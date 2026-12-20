/** Plano e uso: orçamentos criados no mês, teto do grátis e o que o pago libera. */
import { useEffect, useState } from "preact/hooks";
import { api, type EstadoPlano } from "../api";
import { formatBRL } from "../../shared/format";
import { Card, ErrorRetry, ScreenTitle, Skeleton } from "./ui";
import { AssinarThelinkpays, useThelinkpays } from "./assinar-thelinkpays";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

export function nomeMes(mes: string): string {
  const [ano, m] = mes.split("-");
  const idx = Number(m) - 1;
  return MESES[idx] ? `${MESES[idx]} de ${ano}` : mes;
}

export function dataHora(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function textoFase(e: EstadoPlano): { titulo: string; corpo: string; tom: "ok" | "aviso" | "erro" } {
  switch (e.fase) {
    case "ilimitado":
      return { titulo: "Plano pago ativo", corpo: "Orçamentos sem limite neste mês.", tom: "ok" };
    case "livre":
      return {
        titulo: "Plano grátis",
        corpo: `Você ainda pode criar ${Math.max(0, (e.teto ?? 0) - e.usados)} orçamentos neste mês.`,
        tom: "ok",
      };
    case "aviso":
      return {
        titulo: "Perto do limite do mês",
        corpo: `Faltam ${Math.max(0, (e.teto ?? 0) - e.usados)} orçamentos para o limite do plano grátis.`,
        tom: "aviso",
      };
    case "carencia":
      return {
        titulo: "Limite do mês atingido",
        corpo: `Você tem ${e.carencia_horas} horas de folga: dá para criar orçamentos novos até ${dataHora(e.carencia_ate)}.`,
        tom: "aviso",
      };
    case "bloqueado":
      return {
        titulo: "Orçamentos novos pausados até o próximo mês",
        corpo: "Pedidos, visitas, caixa e serviços em andamento seguem normais. Rascunhos já criados ainda podem ser enviados.",
        tom: "erro",
      };
  }
}

export function PlanoView() {
  const tlp = useThelinkpays();
  const [estado, setEstado] = useState<EstadoPlano | null>(null);
  const [erro, setErro] = useState("");

  async function carregar() {
    setErro("");
    try {
      setEstado(await api<EstadoPlano>("GET", "/api/owner/plano"));
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar o plano.");
    }
  }

  useEffect(() => { carregar(); }, []);

  if (erro) return <ErrorRetry erro={erro} onRetry={carregar} />;
  if (!estado) return <Skeleton rows={3} />;

  const fase = textoFase(estado);
  const pct = estado.teto ? Math.min(100, Math.round((estado.usados / estado.teto) * 100)) : 0;
  const p = estado.precos_proposta;

  return (
    <div>
      <ScreenTitle title="Plano e uso" subtitle={`Orçamentos criados em ${nomeMes(estado.mes)}`} />

      <Card>
        <p class={`plano-fase plano-fase-${fase.tom}`}>{fase.titulo}</p>
        <p class="plano-uso-num">
          {estado.usados}
          {estado.teto !== null && <span> de {estado.teto}</span>}
          <span class="plano-uso-rotulo"> {estado.metrica}</span>
        </p>
        {estado.teto !== null && (
          <div
            class="plano-barra"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={estado.teto}
            aria-valuenow={estado.usados}
            aria-label="Orçamentos criados no mês"
          >
            <div class={`plano-barra-cheia plano-barra-${fase.tom}`} style={{ width: `${pct}%` }} />
          </div>
        )}
        <p class="plano-corpo">{fase.corpo}</p>
        <p class="plano-nota">Cada orçamento conta uma vez, quando é criado. Enviar ou reenviar o mesmo orçamento não conta de novo. A contagem zera todo dia 1.</p>
      </Card>

      {estado.plano === "gratis" ? (
        <Card>
          <p class="plano-secao">O que o plano pago libera</p>
          <ul class="plano-lista">
            {estado.recursos_pagos.map((r) => <li key={r}>{r}</li>)}
          </ul>
<AssinarThelinkpays estado={tlp} />
          {!tlp?.ligado && (<>
          <p class="plano-secao">Valores em estudo</p>
          <ul class="plano-lista">
            <li>Mensal: {formatBRL(p.mensal)} por mês</li>
            <li>Anual: {formatBRL(p.mensalNoAnual)} por mês</li>
            <li>Equipe até {p.equipeTecnicos} técnicos: {formatBRL(p.equipeMensal)} por mês</li>
            <li>Usuário extra: {formatBRL(p.usuarioExtraMensal)} por mês</li>
            <li>Mês avulso: {formatBRL(p.mesAvulso)}</li>
          </ul>
          <p class="plano-nota">
            Nada é cobrado por aqui. A ativação do plano pago é feita pela equipe do facin.app, combinada com você pelo WhatsApp.
          </p>
          </>)}
        </Card>
      ) : (
        <Card>
          <p class="plano-secao">Seu plano</p>
          <ul class="plano-lista">
            {estado.ativado_em && <li>Ativado em {dataHora(estado.ativado_em)}</li>}
            {estado.valido_ate && <li>Vale até {dataHora(estado.valido_ate)}</li>}
            <li>Usuários no painel: {estado.usuarios_painel}</li>
            <li>Página pública sem a marca facin.app</li>
          </ul>
        </Card>
      )}
    </div>
  );
}

/** Aviso fixo no topo do painel quando o grátis chega perto ou passa do limite. */
export function PlanoAviso({ onAbrir }: { onAbrir: () => void }) {
  const [estado, setEstado] = useState<EstadoPlano | null>(null);

  useEffect(() => {
    api<EstadoPlano>("GET", "/api/owner/plano", undefined, { timeoutMs: 8000 })
      .then(setEstado)
      .catch(() => setEstado(null));
  }, []);

  if (!estado || (estado.fase !== "aviso" && estado.fase !== "carencia" && estado.fase !== "bloqueado")) return null;
  const fase = textoFase(estado);
  return (
    <button type="button" class={`plano-aviso plano-aviso-${fase.tom}`} onClick={onAbrir} role="status">
      <strong>{fase.titulo}.</strong> {fase.corpo} <span class="plano-aviso-link">Ver plano</span>
    </button>
  );
}
