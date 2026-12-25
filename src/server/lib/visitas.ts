/**
 * Agenda de visitas — técnica e execução, por técnico, sem conflito.
 *
 * O sistema não marca duas visitas no mesmo horário para o mesmo técnico.
 * Visita técnica pode acontecer antes do orçamento; visita de execução
 * exige solicitação aprovada (ou já em visita_agendada).
 */
import { get, query, run } from "../db.ts";
import { isValidDateBR, isValidTimeBR, minutesToTime } from "../../shared/format.ts";
import { getSettings, horarioDoDia } from "./settings.ts";
import { canTransition, getSolicitacao, setStatus } from "./solicitacoes.ts";

export type VisitaTipo = "tecnica" | "execucao";

export interface VisitaRow {
  id: number;
  solicitacao_id: number;
  prestador_id: number;
  tipo: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  endereco: string;
  status: string;
  prestador_name?: string;
  identifier?: string;
  cliente_name?: string;
}

export interface AgendarVisitaInput {
  tenant: string;
  solicitacaoId: number;
  prestadorId: number;
  tipo: VisitaTipo;
  data: string;
  hora: string;
  duracaoMin?: number;
  endereco?: string;
  cobrarTaxaVisita?: boolean;
}

export interface AgendarVisitaResult {
  ok: boolean;
  error?: string;
  visitaId?: number;
}

/** Há sobreposição de horário para o técnico neste dia? */
export async function temConflito(
  tenant: string,
  prestadorId: number,
  dateISO: string,
  startTime: string,
  endTime: string,
  ignorarVisitaId?: number,
): Promise<boolean> {
  const rows = await query<{ id: number; start_time: string; end_time: string }>(
    `SELECT id, start_time, end_time FROM visitas
     WHERE tenant_id = ? AND prestador_id = ? AND scheduled_date = ?
       AND status = 'agendada'`,
    [tenant, prestadorId, dateISO],
  );
  for (const row of rows) {
    if (ignorarVisitaId && row.id === ignorarVisitaId) continue;
    // Sobreposição: start < other.end && end > other.start
    if (startTime < row.end_time && endTime > row.start_time) return true;
  }
  return false;
}

export async function agendarVisita(input: AgendarVisitaInput): Promise<AgendarVisitaResult> {
  const tenant = input.tenant;
  if (!Number.isInteger(input.solicitacaoId) || input.solicitacaoId <= 0) {
    return { ok: false, error: "Informe a solicitação." };
  }
  if (!Number.isInteger(input.prestadorId) || input.prestadorId <= 0) {
    return { ok: false, error: "Escolha o técnico." };
  }
  if (input.tipo !== "tecnica" && input.tipo !== "execucao") {
    return { ok: false, error: "Tipo de visita inválido." };
  }
  if (!isValidDateBR(input.data)) return { ok: false, error: "Data inválida." };
  if (!isValidTimeBR(input.hora)) return { ok: false, error: "Hora inválida." };

  const solicitacao = await getSolicitacao(tenant, input.solicitacaoId);
  if (!solicitacao) return { ok: false, error: "Solicitação não encontrada." };

  if (input.tipo === "execucao") {
    if (!["aprovada", "visita_agendada"].includes(solicitacao.status)) {
      return { ok: false, error: "A visita de execução exige orçamento aprovado." };
    }
  } else {
    // Visita técnica: permitida em solicitada (ou já com orçamento).
    if (["concluida", "cancelada", "recusada"].includes(solicitacao.status)) {
      return { ok: false, error: "Não dá para agendar visita nesta etapa." };
    }
  }

  const prestador = await get<{ id: number; name: string; area: string }>(
    "SELECT id, name, area FROM prestadores WHERE id = ? AND tenant_id = ?",
    [input.prestadorId, tenant],
  );
  if (!prestador) return { ok: false, error: "Técnico não encontrado." };

  const settings = await getSettings(tenant);
  const dia = horarioDoDia(settings, input.data);
  if (!dia) return { ok: false, error: "A empresa não atende neste dia." };
  if (input.hora < dia.inicio || input.hora >= dia.fim) {
    return { ok: false, error: `Horário fora do funcionamento (${dia.inicio} às ${dia.fim}).` };
  }

  const duracao = Math.max(30, input.duracaoMin ?? settings.intervalo_min);
  const endTime = minutesToTime(
    Number(input.hora.slice(0, 2)) * 60 + Number(input.hora.slice(3, 5)) + duracao,
  );
  if (endTime > dia.fim) return { ok: false, error: "A visita termina depois do expediente." };

  if (await temConflito(tenant, input.prestadorId, input.data, input.hora, endTime)) {
    return { ok: false, error: "Este técnico já tem visita neste horário." };
  }

  const endereco = (input.endereco ?? solicitacao.endereco).trim();
  const res = await run(
    `INSERT INTO visitas (
       tenant_id, solicitacao_id, prestador_id, tipo, scheduled_date, start_time, end_time, endereco, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'agendada')`,
    [tenant, solicitacao.id, input.prestadorId, input.tipo, input.data, input.hora, endTime, endereco],
  );
  const visitaId = Number(res.lastInsertRowid);

  // Taxa de visita técnica: cobra e registra na solicitação.
  if (input.tipo === "tecnica" && input.cobrarTaxaVisita !== false && settings.taxa_visita > 0) {
    await run(
      `UPDATE solicitacoes SET taxa_visita_cobrada = ?, updated_at = datetime('now')
       WHERE id = ? AND tenant_id = ? AND taxa_visita_cobrada = 0`,
      [settings.taxa_visita, solicitacao.id, tenant],
    );
  }

  // Visita de execução (ou técnica já com orçamento aprovado) avança para visita_agendada.
  // Visita técnica ainda em "solicitada" não muda o status — o orçamento vem depois.
  if (input.tipo === "execucao" || solicitacao.status === "aprovada") {
    if (canTransition(solicitacao.status, "visita_agendada") || solicitacao.status === "visita_agendada") {
      if (solicitacao.status !== "visita_agendada") {
        await setStatus(tenant, solicitacao.id, "visita_agendada");
      }
    }
  } else {
    await run(
      "UPDATE solicitacoes SET updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
      [solicitacao.id, tenant],
    );
  }

  return { ok: true, visitaId };
}

export async function getVisita(tenant: string, id: number): Promise<VisitaRow | null> {
  return (await get<VisitaRow>(
    `SELECT v.*, p.name as prestador_name, s.identifier, c.name as cliente_name
     FROM visitas v
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE v.id = ? AND v.tenant_id = ?`,
    [id, tenant],
  )) ?? null;
}

export async function listVisitasForDate(tenant: string, dateISO: string): Promise<VisitaRow[]> {
  return query<VisitaRow>(
    `SELECT v.*, p.name as prestador_name, s.identifier, c.name as cliente_name
     FROM visitas v
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE v.tenant_id = ? AND v.scheduled_date = ?
     ORDER BY v.start_time, v.id`,
    [tenant, dateISO],
  );
}

export async function listVisitasForPrestador(
  tenant: string, prestadorId: number, dateISO: string,
): Promise<VisitaRow[]> {
  return query<VisitaRow>(
    `SELECT v.*, p.name as prestador_name, s.identifier, c.name as cliente_name
     FROM visitas v
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE v.tenant_id = ? AND v.prestador_id = ? AND v.scheduled_date = ?
     ORDER BY v.start_time`,
    [tenant, prestadorId, dateISO],
  );
}

export async function cancelarVisita(tenant: string, visitaId: number): Promise<boolean> {
  const visita = await getVisita(tenant, visitaId);
  if (!visita || visita.status === "cancelada" || visita.status === "concluida") return false;
  await run(
    "UPDATE visitas SET status = 'cancelada', updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
    [visitaId, tenant],
  );
  return true;
}
