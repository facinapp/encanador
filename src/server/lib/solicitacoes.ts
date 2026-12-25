/**
 * Solicitações — máquina de status, caixa do dia e resumo.
 *
 * Status: solicitada -> orcamento_enviado -> aprovada -> visita_agendada -> concluida
 *          solicitada/orcamento_enviado/aprovada/visita_agendada -> cancelada
 *          orcamento_enviado -> recusada
 * Concluir exige forma de pagamento.
 */
import { get, query, run } from "../db.ts";
import { formatBRL } from "../../shared/format.ts";

export interface SolicitacaoRow {
  id: number;
  identifier: string;
  cliente_id: number;
  tipo_servico_id: number;
  endereco: string;
  descricao_problema: string;
  status: string;
  status_em: string;
  origem: string;
  observacoes: string;
  total: number;
  forma_pagamento: string;
  taxa_visita_cobrada: number;
  taxa_visita_abatida: number;
  sinal_valor: number;
  sinal_status: string;
  cliente_name: string;
  cliente_phone: string;
  tipo_servico_nome: string;
  tipo_servico_area: string;
}

export const SOLICITACAO_STATUSES = [
  "solicitada", "orcamento_enviado", "aprovada", "visita_agendada",
  "concluida", "cancelada", "recusada",
] as const;

export type SolicitacaoStatus = (typeof SOLICITACAO_STATUSES)[number];

export const STATUS_LABELS: Record<SolicitacaoStatus, string> = {
  solicitada: "Solicitada",
  orcamento_enviado: "Orçamento enviado",
  aprovada: "Aprovada",
  visita_agendada: "Visita agendada",
  concluida: "Concluída",
  cancelada: "Cancelada",
  recusada: "Recusada",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as SolicitacaoStatus] ?? status;
}

/** Transições permitidas de status. */
export const ALLOWED_TRANSITIONS: Record<SolicitacaoStatus, SolicitacaoStatus[]> = {
  solicitada: ["orcamento_enviado", "cancelada", "visita_agendada"],
  orcamento_enviado: ["aprovada", "recusada", "cancelada"],
  aprovada: ["visita_agendada", "cancelada"],
  visita_agendada: ["concluida", "cancelada"],
  concluida: [],
  cancelada: [],
  recusada: [],
};

export function canTransition(from: string, to: string): boolean {
  const allowed = ALLOWED_TRANSITIONS[from as SolicitacaoStatus];
  return allowed ? (allowed as string[]).includes(to) : false;
}

const SOLICITACAO_SELECT = `
  SELECT s.*, c.name as cliente_name, c.phone as cliente_phone,
         t.nome as tipo_servico_nome, t.area as tipo_servico_area
  FROM solicitacoes s
  LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
  LEFT JOIN tipos_servico t ON t.id = s.tipo_servico_id AND t.tenant_id = s.tenant_id
`;

export async function getSolicitacao(tenant: string, id: number): Promise<SolicitacaoRow | null> {
  const row = await get<SolicitacaoRow>(
    `${SOLICITACAO_SELECT} WHERE s.id = ? AND s.tenant_id = ?`,
    [id, tenant],
  );
  return row ?? null;
}

export async function getSolicitacaoByIdentifier(tenant: string, identifier: string): Promise<SolicitacaoRow | null> {
  const row = await get<SolicitacaoRow>(
    `${SOLICITACAO_SELECT} WHERE s.identifier = ? AND s.tenant_id = ?`,
    [identifier, tenant],
  );
  return row ?? null;
}

export async function listSolicitacoes(tenant: string, status?: string): Promise<SolicitacaoRow[]> {
  if (status) {
    return query<SolicitacaoRow>(
      `${SOLICITACAO_SELECT} WHERE s.tenant_id = ? AND s.status = ? ORDER BY s.created_at DESC, s.id DESC`,
      [tenant, status],
    );
  }
  return query<SolicitacaoRow>(
    `${SOLICITACAO_SELECT} WHERE s.tenant_id = ? ORDER BY s.created_at DESC, s.id DESC LIMIT 200`,
    [tenant],
  );
}

export async function listSolicitacoesForCliente(tenant: string, clienteId: number): Promise<SolicitacaoRow[]> {
  return query<SolicitacaoRow>(
    `${SOLICITACAO_SELECT} WHERE s.tenant_id = ? AND s.cliente_id = ? ORDER BY s.created_at DESC`,
    [tenant, clienteId],
  );
}

export async function setStatus(
  tenant: string, id: number, status: string, extra: Record<string, unknown> = {},
): Promise<void> {
  const sets = ["status = ?", "status_em = datetime('now')", "updated_at = datetime('now')"];
  const values: unknown[] = [status];
  if (typeof extra.forma_pagamento === "string") {
    sets.push("forma_pagamento = ?");
    values.push(extra.forma_pagamento);
  }
  if (typeof extra.total === "number") {
    sets.push("total = ?");
    values.push(extra.total);
  }
  if (typeof extra.taxa_visita_abatida === "number") {
    sets.push("taxa_visita_abatida = ?");
    values.push(extra.taxa_visita_abatida);
  }
  if (typeof extra.sinal_valor === "number") {
    sets.push("sinal_valor = ?");
    values.push(extra.sinal_valor);
  }
  if (typeof extra.sinal_status === "string") {
    sets.push("sinal_status = ?");
    values.push(extra.sinal_status);
  }
  if (typeof extra.sinal_pix === "string") {
    sets.push("sinal_pix = ?");
    values.push(extra.sinal_pix);
  }
  values.push(id, tenant);
  await run(
    `UPDATE solicitacoes SET ${sets.join(", ")} WHERE id = ? AND tenant_id = ?`,
    values,
  );
}

export interface CaixaRow {
  date: string;
  total: number;
  por_forma: Record<string, number>;
  por_prestador: Array<{ prestador_id: number; prestador_name: string; total: number; visitas: number }>;
  servicos: number;
  taxas_visita: number;
  sinais: number;
}

/** Caixa do dia: serviços concluídos + taxas de visita + sinais no dia. */
export async function caixaDoDia(tenant: string, dateISO: string): Promise<CaixaRow> {
  // Serviço concluído entra no dia da visita de execução (ou, sem ela, no dia da conclusão).
  const concluidos = await query<{
    total: number; forma_pagamento: string; taxa_visita_abatida: number; id: number;
  }>(
    `SELECT s.id, s.total, s.forma_pagamento, s.taxa_visita_abatida
     FROM solicitacoes s
     LEFT JOIN visitas v ON v.solicitacao_id = s.id AND v.tenant_id = s.tenant_id
       AND v.tipo = 'execucao' AND v.status != 'cancelada'
     WHERE s.tenant_id = ? AND s.status = 'concluida'
       AND COALESCE(v.scheduled_date, substr(s.status_em, 1, 10)) = ?`,
    [tenant, dateISO],
  );
  const taxas = await query<{ valor: number; forma_pagamento: string; prestador_id: number; prestador_name: string }>(
    `SELECT s.taxa_visita_cobrada as valor, COALESCE(s.forma_pagamento, 'não informado') as forma_pagamento,
            v.prestador_id, COALESCE(p.name, '') as prestador_name
     FROM solicitacoes s
     JOIN visitas v ON v.solicitacao_id = s.id AND v.tenant_id = s.tenant_id AND v.tipo = 'tecnica'
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     WHERE s.tenant_id = ? AND s.taxa_visita_cobrada > 0 AND substr(v.scheduled_date, 1, 10) = ?`,
    [tenant, dateISO],
  );
  const sinais = await query<{ valor: number; forma_pagamento: string }>(
    `SELECT sinal_valor as valor, COALESCE(forma_pagamento, 'pix') as forma_pagamento
     FROM solicitacoes
     WHERE tenant_id = ? AND sinal_status = 'confirmado' AND substr(updated_at, 1, 10) = ?`,
    [tenant, dateISO],
  );

  const porForma: Record<string, number> = {};
  const prestadorMap = new Map<number, { prestador_name: string; total: number; visitas: number }>();
  let total = 0;
  let servicos = 0;
  let taxasVisita = 0;
  let sinaisTotal = 0;

  // Uma query só para as visitas de execução dos concluídos (sem N+1).
  const concluidoIds = concluidos.map((r) => r.id);
  const visitasExecAll = concluidoIds.length === 0
    ? []
    : await query<{ solicitacao_id: number; prestador_id: number; prestador_name: string }>(
      `SELECT v.solicitacao_id, v.prestador_id, COALESCE(p.name, '') as prestador_name
       FROM visitas v LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
       WHERE v.tenant_id = ? AND v.tipo = 'execucao' AND v.status != 'cancelada'
         AND v.solicitacao_id IN (${concluidoIds.map(() => "?").join(", ")})`,
      [tenant, ...concluidoIds],
    );
  const visitasPorSolicitacao = new Map<number, Array<{ prestador_id: number; prestador_name: string }>>();
  for (const v of visitasExecAll) {
    const list = visitasPorSolicitacao.get(v.solicitacao_id) ?? [];
    list.push({ prestador_id: v.prestador_id, prestador_name: v.prestador_name });
    visitasPorSolicitacao.set(v.solicitacao_id, list);
  }

  for (const row of concluidos) {
    const forma = row.forma_pagamento || "não informado";
    // O total do serviço já desconta a taxa abatida no orçamento aprovado.
    porForma[forma] = (porForma[forma] ?? 0) + row.total;
    total += row.total;
    servicos += 1;
    for (const v of visitasPorSolicitacao.get(row.id) ?? []) {
      const entry = prestadorMap.get(v.prestador_id) ?? { prestador_name: v.prestador_name, total: 0, visitas: 0 };
      entry.total += row.total;
      entry.visitas += 1;
      prestadorMap.set(v.prestador_id, entry);
    }
  }

  for (const row of taxas) {
    const forma = row.forma_pagamento || "não informado";
    // Taxa de visita entra no caixa; se foi abatida depois, o abatimento
    // já aparece no total do serviço (sem conta escondida).
    porForma[forma] = (porForma[forma] ?? 0) + row.valor;
    total += row.valor;
    taxasVisita += row.valor;
    const entry = prestadorMap.get(row.prestador_id) ?? { prestador_name: row.prestador_name, total: 0, visitas: 0 };
    entry.total += row.valor;
    entry.visitas += 1;
    prestadorMap.set(row.prestador_id, entry);
  }

  for (const row of sinais) {
    const forma = row.forma_pagamento || "pix";
    porForma[forma] = (porForma[forma] ?? 0) + row.valor;
    total += row.valor;
    sinaisTotal += row.valor;
  }

  return {
    date: dateISO,
    total: Math.round(total * 100) / 100,
    por_forma: Object.fromEntries(
      Object.entries(porForma).map(([k, v]) => [k, Math.round(v * 100) / 100]),
    ),
    por_prestador: [...prestadorMap.entries()].map(([id, v]) => ({
      prestador_id: id,
      prestador_name: v.prestador_name,
      total: Math.round(v.total * 100) / 100,
      visitas: v.visitas,
    })),
    servicos,
    taxas_visita: Math.round(taxasVisita * 100) / 100,
    sinais: Math.round(sinaisTotal * 100) / 100,
  };
}

/** Resumo do dia para o painel: visitas do dia + fila de solicitações. */
export async function resumoDoDia(tenant: string, dateISO: string): Promise<{
  date: string;
  total_visitas: number;
  por_status: Record<string, number>;
  receita: number;
  visitas: Array<{
    id: number; solicitacao_id: number; identifier: string; tipo: string;
    start_time: string; end_time: string; endereco: string; status: string;
    prestador_name: string; cliente_name: string; tipo_servico_nome: string;
  }>;
  solicitacoes_abertas: number;
}> {
  const visitas = await query<{
    id: number; solicitacao_id: number; identifier: string; tipo: string;
    start_time: string; end_time: string; endereco: string; status: string;
    prestador_name: string; cliente_name: string; tipo_servico_nome: string;
  }>(
    `SELECT v.id, v.solicitacao_id, s.identifier, v.tipo, v.start_time, v.end_time,
            v.endereco, v.status, COALESCE(p.name, '') as prestador_name,
            COALESCE(c.name, '') as cliente_name, COALESCE(t.nome, '') as tipo_servico_nome
     FROM visitas v
     JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     LEFT JOIN tipos_servico t ON t.id = s.tipo_servico_id AND t.tenant_id = s.tenant_id
     WHERE v.tenant_id = ? AND v.scheduled_date = ? AND v.status != 'cancelada'
     ORDER BY v.start_time, v.id`,
    [tenant, dateISO],
  );
  const porStatus: Record<string, number> = {};
  for (const v of visitas) {
    porStatus[v.status] = (porStatus[v.status] ?? 0) + 1;
  }
  const abertas = await get<{ count: number }>(
    `SELECT COUNT(*) as count FROM solicitacoes
     WHERE tenant_id = ? AND status IN ('solicitada', 'orcamento_enviado', 'aprovada', 'visita_agendada')`,
    [tenant],
  );
  const caixa = await caixaDoDia(tenant, dateISO);
  return {
    date: dateISO,
    total_visitas: visitas.length,
    por_status: porStatus,
    receita: caixa.total,
    visitas,
    solicitacoes_abertas: abertas?.count ?? 0,
  };
}

/** Formata o caixa do dia em texto (para o painel). */
export function caixaResumoTexto(caixa: CaixaRow): string {
  const formas = Object.entries(caixa.por_forma)
    .map(([forma, valor]) => `${forma}: ${formatBRL(valor)}`)
    .join(", ");
  return `Caixa de ${caixa.date}: ${formatBRL(caixa.total)} (${caixa.servicos} serviços, ${caixa.taxas_visita} em taxas de visita). ${formas}`;
}
