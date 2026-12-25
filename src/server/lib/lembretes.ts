/**
 * Fila de WhatsApp MANUAL — padrão de nascimento do facin.
 *
 * NÃO há envio automático aqui: nada de Cloud API, template Meta, cron de
 * envio ou credencial. A fila é uma lista de "toques" do dono: cada linha
 * é uma mensagem pronta que ele envia com 1 toque, abrindo o wa.me no
 * WhatsApp do celular dele, pelo número da própria empresa, sem custo.
 *
 * Tipos:
 *   - confirmacao: a visita acabou de ser agendada; aparece na fila
 *     "Confirmar hoje" do painel.
 *   - lembrete: uma janela antes do horário (padrão 1 dia e 2h antes).
 *   - orcamento: orçamento pronto para enviar ao cliente.
 *
 * Idempotência: índice único (tenant, visita, tipo, janela).
 * Anti-spam: cliente com `nao_receber_whatsapp` não gera linha nenhuma.
 */
import { get, query, run } from "../db.ts";
import { confirmacaoDonoMessage, waMeLink } from "../../shared/mensagens.ts";
import { reminderMessage } from "./whatsapp.ts";

export type TipoFila = "confirmacao" | "lembrete" | "orcamento";

export interface FilaItem {
  id: number;
  visita_id: number;
  identifier: string;
  cliente_id: number;
  cliente_name: string;
  cliente_phone: string;
  tipo: TipoFila;
  janela_min: number | null;
  mensagem: string;
  enviar_apos: string;
  status: string;
  whatsapp_link: string;
  scheduled_date: string;
  start_time: string;
}

/** "2027-01-15" + "10:00" menos `minutos` -> "2027-01-14T10:00" (hora local). */
export function dueISO(dateISO: string, startTime: string, minutos: number): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  const [hh, mm] = startTime.split(":").map(Number);
  const dt = new Date(y, m - 1, d, hh, mm - minutos, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}T${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

/** "2027-01-15T10:00" (hora local) -> Date. */
export function parseLocalISO(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
}

/** A janela já venceu? (enviar_apos <= agora, comparando como texto ISO local). */
export function janelaVencida(enviarApos: string, agora: Date): boolean {
  const p = (n: number) => String(n).padStart(2, "0");
  const agoraISO = `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}T${p(agora.getHours())}:${p(agora.getMinutes())}`;
  return enviarApos <= agoraISO;
}

export interface VisitaFila {
  id: number;
  identifier: string;
  cliente_id: number;
  cliente_name: string;
  cliente_phone: string;
  tecnico_name: string;
  servico_nome: string;
  endereco: string;
  scheduled_date: string;
  start_time: string;
  status: string;
  nao_receber_whatsapp: number;
}

/** Dados da visita prontos para montar as mensagens da fila. */
export async function carregarVisitaFila(tenant: string, visitaId: number): Promise<VisitaFila | null> {
  const row = await get<Record<string, unknown>>(
    `SELECT v.id, s.identifier, s.cliente_id, c.name as cliente_name, c.phone as cliente_phone,
            COALESCE(p.name, '') as tecnico_name, v.scheduled_date, v.start_time, v.status,
            COALESCE(c.nao_receber_whatsapp, 0) as nao_receber_whatsapp,
            COALESCE(t.nome, '') as servico_nome, v.endereco
     FROM visitas v
     JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     LEFT JOIN tipos_servico t ON t.id = s.tipo_servico_id AND t.tenant_id = s.tenant_id
     WHERE v.id = ? AND v.tenant_id = ?`,
    [visitaId, tenant],
  );
  if (!row) return null;
  return {
    id: row.id as number,
    identifier: row.identifier as string,
    cliente_id: row.cliente_id as number,
    cliente_name: (row.cliente_name as string) || "",
    cliente_phone: (row.cliente_phone as string) || "",
    tecnico_name: (row.tecnico_name as string) || "",
    servico_nome: (row.servico_nome as string) || "",
    endereco: (row.endereco as string) || "",
    scheduled_date: row.scheduled_date as string,
    start_time: row.start_time as string,
    status: row.status as string,
    nao_receber_whatsapp: Number(row.nao_receber_whatsapp ?? 0),
  };
}

/**
 * Gera a fila de uma visita: 1 confirmação + 1 lembrete por janela.
 * Idempotente e silenciosa quando o cliente optou por não receber.
 */
export async function gerarFilaParaVisita(
  tenant: string, shopName: string, visita: VisitaFila, janelasMin: number[],
): Promise<number> {
  if (visita.nao_receber_whatsapp === 1) return 0;
  if (visita.status === "cancelada" || visita.status === "concluida") return 0;
  const base = {
    shopName,
    clientName: visita.cliente_name,
    servicoNome: visita.servico_nome || "serviço",
    tecnicoName: visita.tecnico_name || "a equipe",
    date: visita.scheduled_date,
    startTime: visita.start_time,
    endereco: visita.endereco || "",
  };
  const confirmacao = confirmacaoDonoMessage(base);
  await run(
    `INSERT OR IGNORE INTO lembretes_fila (tenant_id, visita_id, tipo, janela_min, mensagem, enviar_apos)
     VALUES (?, ?, 'confirmacao', 0, ?, datetime('now'))`,
    [tenant, visita.id, confirmacao],
  );
  for (const janela of janelasMin) {
    const texto = reminderMessage(base);
    await run(
      `INSERT OR IGNORE INTO lembretes_fila (tenant_id, visita_id, tipo, janela_min, mensagem, enviar_apos)
       VALUES (?, ?, 'lembrete', ?, ?, ?)`,
      [tenant, visita.id, janela, texto, dueISO(visita.scheduled_date, visita.start_time, janela)],
    );
  }
  const count = await get<{ count: number }>(
    "SELECT COUNT(*) as count FROM lembretes_fila WHERE tenant_id = ? AND visita_id = ?",
    [tenant, visita.id],
  );
  return count?.count ?? 0;
}

/** Enfileira mensagem de orçamento (visita_id=0 não cabe no FK — usamos solicitação via mensagem avulsa). */
export async function enfileirarOrcamento(
  tenant: string,
  clienteId: number,
  clientePhone: string,
  mensagem: string,
): Promise<void> {
  // Orçamento não tem visita ainda: guardamos como mensagem agendada manual.
  const res = await run(
    `INSERT INTO mensagens_agendadas (tenant_id, titulo, mensagem, tipo, enviar_apos, status)
     VALUES (?, 'Orçamento pronto', ?, 'orcamento', datetime('now'), 'agendada')`,
    [tenant, mensagem],
  );
  await run(
    `INSERT INTO mensagem_envios (tenant_id, mensagem_id, cliente_id, status)
     VALUES (?, ?, ?, 'pendente')`,
    [tenant, Number(res.lastInsertRowid), clienteId],
  );
  void clientePhone;
}

/** Apaga as linhas pendentes de uma visita (reagendamento: regera depois). */
export async function limparFilaPendente(tenant: string, visitaId: number): Promise<void> {
  await run(
    "DELETE FROM lembretes_fila WHERE tenant_id = ? AND visita_id = ? AND status = 'pendente'",
    [tenant, visitaId],
  );
}

/** Cancela as linhas pendentes (visita cancelada ou concluída). */
export async function cancelarFilaPendente(tenant: string, visitaId: number): Promise<void> {
  await run(
    "UPDATE lembretes_fila SET status = 'cancelado' WHERE tenant_id = ? AND visita_id = ? AND status = 'pendente'",
    [tenant, visitaId],
  );
}

/** A fila do tenant, com o link wa.me pronto por item. */
export async function listarFila(tenant: string): Promise<FilaItem[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT f.id, f.visita_id, f.tipo, f.janela_min, f.mensagem, f.enviar_apos, f.status,
            s.identifier, s.cliente_id, v.scheduled_date, v.start_time,
            c.name as cliente_name, c.phone as cliente_phone
     FROM lembretes_fila f
     JOIN visitas v ON v.id = f.visita_id AND v.tenant_id = f.tenant_id
     JOIN solicitacoes s ON s.id = v.solicitacao_id AND s.tenant_id = v.tenant_id
     LEFT JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE f.tenant_id = ? AND f.status IN ('pendente', 'enviado')
     ORDER BY f.enviar_apos ASC, f.id ASC`,
    [tenant],
  );
  return rows.map((r) => {
    const mensagem = (r.mensagem as string) || "";
    return {
      id: r.id as number,
      visita_id: r.visita_id as number,
      identifier: (r.identifier as string) || "",
      cliente_id: (r.cliente_id as number) ?? 0,
      cliente_name: (r.cliente_name as string) || "",
      cliente_phone: (r.cliente_phone as string) || "",
      tipo: (r.tipo as TipoFila) || "lembrete",
      janela_min: (r.janela_min as number | null) ?? null,
      mensagem,
      enviar_apos: (r.enviar_apos as string) || "",
      status: (r.status as string) || "pendente",
      whatsapp_link: waMeLink((r.cliente_phone as string) || "", mensagem),
      scheduled_date: (r.scheduled_date as string) || "",
      start_time: (r.start_time as string) || "",
    };
  });
}

/**
 * Marca um item como enviado pelo dono. Confirmação enviada não muda
 * o status da solicitação (já está em visita_agendada); só registra o envio.
 */
export async function marcarFilaEnviada(tenant: string, filaId: number): Promise<boolean> {
  const row = await get<{ id: number; visita_id: number; tipo: string }>(
    "SELECT id, visita_id, tipo FROM lembretes_fila WHERE id = ? AND tenant_id = ?",
    [filaId, tenant],
  );
  if (!row) return false;
  await run(
    "UPDATE lembretes_fila SET status = 'enviado', enviado_em = datetime('now') WHERE id = ? AND tenant_id = ?",
    [filaId, tenant],
  );
  return true;
}
