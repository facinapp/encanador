/**
 * Plano por tenant, uso mensal e soft-paywall.
 *
 * Fases do grátis no mês (America/Sao_Paulo):
 *   livre -> aviso (80% do teto) -> carencia (72h após atingir) -> bloqueado.
 * Bloqueado só impede CRIAR orçamento novo. Caixa, agenda, visitas,
 * conclusão de serviço, pedidos da página pública e leitura nunca travam.
 * Plano pago: sem teto, nunca bloqueia.
 */
import { get, run } from "../db.ts";
import { PLANO_CONFIG, type Plano } from "./plano-config.ts";

let relogio: () => Date = () => new Date();

/** Só para testes: fixa o "agora" do plano. `null` volta ao relógio real. */
export function definirRelogio(fn: (() => Date) | null): void {
  relogio = fn ?? (() => new Date());
}

export function agora(): Date {
  return relogio();
}

const fmtMes = new Intl.DateTimeFormat("en-CA", {
  timeZone: PLANO_CONFIG.fusoHorario,
  year: "numeric",
  month: "2-digit",
});

/** AAAA-MM do instante no fuso de São Paulo. */
export function mesSaoPaulo(d: Date): string {
  const parts = fmtMes.formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value ?? "0000";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
}

export interface PlanoTenant {
  plano: Plano;
  ativado_em: string;
  valido_ate: string;
  origem: string;
  usuarios_extra: number;
}

export async function getPlano(tenant: string, now: Date = agora()): Promise<PlanoTenant> {
  const row = await get<PlanoTenant>(
    "SELECT plano, ativado_em, valido_ate, origem, usuarios_extra FROM tenant_plano WHERE tenant_id = ?",
    [tenant],
  );
  if (!row) {
    return { plano: "gratis", ativado_em: "", valido_ate: "", origem: "", usuarios_extra: 0 };
  }
  const vencido = row.plano === "pago" && row.valido_ate !== "" && new Date(row.valido_ate).getTime() <= now.getTime();
  return { ...row, plano: vencido ? "gratis" : row.plano };
}

export async function ativarPlano(
  tenant: string,
  input: { plano: Plano; valido_ate?: string; usuarios_extra?: number; observacao?: string },
  now: Date = agora(),
): Promise<PlanoTenant> {
  await run(
    `INSERT INTO tenant_plano (tenant_id, plano, ativado_em, valido_ate, origem, usuarios_extra, observacao, updated_at)
     VALUES (?, ?, ?, ?, 'manual', ?, ?, datetime('now'))
     ON CONFLICT(tenant_id) DO UPDATE SET
       plano = excluded.plano, ativado_em = excluded.ativado_em, valido_ate = excluded.valido_ate,
       origem = 'manual', usuarios_extra = excluded.usuarios_extra, observacao = excluded.observacao,
       updated_at = datetime('now')`,
    [
      tenant, input.plano, now.toISOString(), input.valido_ate ?? "",
      Math.max(0, Math.floor(input.usuarios_extra ?? 0)), (input.observacao ?? "").slice(0, 200),
    ],
  );
  return getPlano(tenant, now);
}

interface UsoRow { quantidade: number; teto_atingido_em: string }

async function usoDoMes(tenant: string, mes: string): Promise<UsoRow> {
  return (await get<UsoRow>(
    "SELECT quantidade, teto_atingido_em FROM uso_mensal WHERE tenant_id = ? AND mes = ? AND metrica = ?",
    [tenant, mes, PLANO_CONFIG.metrica.chave],
  )) ?? { quantidade: 0, teto_atingido_em: "" };
}

async function marcarTetoAtingido(tenant: string, mes: string, now: Date): Promise<void> {
  await run(
    `UPDATE uso_mensal SET teto_atingido_em = ?, updated_at = datetime('now')
     WHERE tenant_id = ? AND mes = ? AND metrica = ? AND teto_atingido_em = ''`,
    [now.toISOString(), tenant, mes, PLANO_CONFIG.metrica.chave],
  );
}

/**
 * Conta a conclusão de um registro da métrica (orçamento enviado).
 * Idempotente: o mesmo registro nunca conta duas vezes.
 */
export async function registrarConclusao(
  tenant: string,
  registroId: number,
  now: Date = agora(),
): Promise<{ contou: boolean }> {
  const mes = mesSaoPaulo(now);
  const metrica = PLANO_CONFIG.metrica.chave;
  const ins = await run(
    `INSERT OR IGNORE INTO uso_eventos (tenant_id, metrica, registro_id, mes, concluido_em)
     VALUES (?, ?, ?, ?, ?)`,
    [tenant, metrica, registroId, mes, now.toISOString()],
  );
  if (!ins.changes) return { contou: false };
  await run(
    `INSERT INTO uso_mensal (tenant_id, mes, metrica, quantidade) VALUES (?, ?, ?, 1)
     ON CONFLICT(tenant_id, mes, metrica) DO UPDATE SET
       quantidade = quantidade + 1, updated_at = datetime('now')`,
    [tenant, mes, metrica],
  );
  const plano = await getPlano(tenant, now);
  if (plano.plano === "gratis") {
    const uso = await usoDoMes(tenant, mes);
    if (uso.quantidade >= PLANO_CONFIG.gratis.tetoMensal) await marcarTetoAtingido(tenant, mes, now);
  }
  return { contou: true };
}

export type FaseUso = "ilimitado" | "livre" | "aviso" | "carencia" | "bloqueado";

export interface EstadoPlano {
  plano: Plano;
  ativado_em: string;
  valido_ate: string;
  mes: string;
  metrica: string;
  usados: number;
  teto: number | null;
  fase: FaseUso;
  carencia_ate: string;
  marca_facin: boolean;
  usuarios_painel: number;
  recursos_pagos: readonly string[];
  precos_proposta: typeof PLANO_CONFIG.precosProposta;
  carencia_horas: number;
}

export async function estadoPlano(tenant: string, now: Date = agora()): Promise<EstadoPlano> {
  const plano = await getPlano(tenant, now);
  const mes = mesSaoPaulo(now);
  const uso = await usoDoMes(tenant, mes);
  const teto = PLANO_CONFIG.gratis.tetoMensal;
  let fase: FaseUso = "ilimitado";
  let carenciaAte = "";
  if (plano.plano === "gratis") {
    if (uso.quantidade >= teto) {
      const inicio = uso.teto_atingido_em ? new Date(uso.teto_atingido_em) : now;
      const fim = new Date(inicio.getTime() + PLANO_CONFIG.carenciaHoras * 3_600_000);
      carenciaAte = fim.toISOString();
      fase = now.getTime() < fim.getTime() ? "carencia" : "bloqueado";
    } else if (uso.quantidade >= Math.ceil(teto * PLANO_CONFIG.avisoEmFracao)) {
      fase = "aviso";
    } else {
      fase = "livre";
    }
  }
  return {
    plano: plano.plano,
    ativado_em: plano.ativado_em,
    valido_ate: plano.valido_ate,
    mes,
    metrica: PLANO_CONFIG.metrica.nome,
    usados: uso.quantidade,
    teto: plano.plano === "gratis" ? teto : null,
    fase,
    carencia_ate: carenciaAte,
    marca_facin: plano.plano === "gratis",
    usuarios_painel: PLANO_CONFIG.gratis.usuariosPainel + (plano.plano === "pago" ? plano.usuarios_extra : 0),
    recursos_pagos: PLANO_CONFIG.recursosPagos,
    precos_proposta: PLANO_CONFIG.precosProposta,
    carencia_horas: PLANO_CONFIG.carenciaHoras,
  };
}

/**
 * Pode criar um registro novo da métrica? Falso só no grátis, depois da
 * carência. Se o teto foi atingido sem marca (ex.: plano voltou a grátis
 * no meio do mês), a carência começa agora.
 */
export async function podeCriarNovo(tenant: string, now: Date = agora()): Promise<{ ok: boolean; estado: EstadoPlano }> {
  const plano = await getPlano(tenant, now);
  if (plano.plano === "gratis") {
    const mes = mesSaoPaulo(now);
    const uso = await usoDoMes(tenant, mes);
    if (uso.quantidade >= PLANO_CONFIG.gratis.tetoMensal && !uso.teto_atingido_em) {
      await marcarTetoAtingido(tenant, mes, now);
    }
  }
  const estado = await estadoPlano(tenant, now);
  return { ok: estado.fase !== "bloqueado", estado };
}

export function mensagemBloqueio(): string {
  return (
    `Você chegou a ${PLANO_CONFIG.gratis.tetoMensal} ${PLANO_CONFIG.metrica.nome} neste mês e a carência de ` +
    `${PLANO_CONFIG.carenciaHoras} horas terminou. Orçamentos novos voltam no próximo mês ou com o plano pago. ` +
    "Pedidos, visitas, caixa e serviços em andamento seguem normais."
  );
}
