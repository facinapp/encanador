/**
 * Retenção — sinal via Pix e lista "Hora de voltar".
 *
 * Tudo manual e sem cobrança automática: o sinal é confirmado à mão pelo
 * dono; o lembrete de retorno é mensagem pronta via wa.me. Inclui
 * orçamentos parados sem resposta.
 */
import { get, query } from "../db.ts";
import type { SinalTipo } from "./settings.ts";

/** Arredonda reais para centavos, sem erro de ponto flutuante. */
export function arredondarCentavos(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/**
 * Valor do sinal para um total: fixo (R$) ou percentual do total, limitado
 * ao total. Tipo "nenhum" ou total zerado -> 0.
 */
export function calcularSinal(tipo: SinalTipo, valorConfig: number, total: number): number {
  if (total <= 0) return 0;
  if (tipo === "fixo") return Math.min(arredondarCentavos(valorConfig), total);
  if (tipo === "percentual") return Math.min(arredondarCentavos((total * valorConfig) / 100), total);
  return 0;
}

/** Mês AAAA-MM de uma data AAAA-MM-DD. */
export function mesDe(dataISO: string): string {
  return (dataISO ?? "").slice(0, 7);
}

/** Último serviço concluído de cada cliente — base da lista "Hora de voltar". */
export interface RetornoRow {
  cliente_id: number;
  cliente_name: string;
  cliente_phone: string;
  ultima_visita: string;
  dias_sem_visita: number;
  motivo: "sem_servico" | "orcamento_parado";
}

export async function listarRetorno(tenant: string, retornoDias: number, hojeISO: string): Promise<RetornoRow[]> {
  const rows = await query<{
    cliente_id: number; cliente_name: string; cliente_phone: string; ultima_visita: string;
  }>(
    `SELECT s.cliente_id, c.name as cliente_name, c.phone as cliente_phone,
            MAX(substr(s.status_em, 1, 10)) as ultima_visita
     FROM solicitacoes s
     JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE s.tenant_id = ? AND s.status = 'concluida'
       AND COALESCE(c.nao_receber_whatsapp, 0) = 0
     GROUP BY s.cliente_id`,
    [tenant],
  );
  const hoje = new Date(`${hojeISO}T12:00:00`);
  const out: RetornoRow[] = [];
  for (const r of rows) {
    const ultima = new Date(`${r.ultima_visita}T12:00:00`);
    const dias = Math.floor((hoje.getTime() - ultima.getTime()) / (1000 * 60 * 60 * 24));
    if (dias < retornoDias) continue;
    const aberto = await get<{ count: number }>(
      `SELECT COUNT(*) as count FROM solicitacoes
       WHERE tenant_id = ? AND cliente_id = ?
         AND status IN ('solicitada', 'orcamento_enviado', 'aprovada', 'visita_agendada')`,
      [tenant, r.cliente_id],
    );
    if ((aberto?.count ?? 0) > 0) continue;
    out.push({
      cliente_id: r.cliente_id,
      cliente_name: r.cliente_name,
      cliente_phone: r.cliente_phone,
      ultima_visita: r.ultima_visita,
      dias_sem_visita: dias,
      motivo: "sem_servico",
    });
  }

  // Orçamentos enviados sem resposta há mais de retornoDias/2 (mínimo 3 dias).
  const paradoDias = Math.max(3, Math.floor(retornoDias / 2));
  const orcamentos = await query<{
    cliente_id: number; cliente_name: string; cliente_phone: string; enviado_em: string;
  }>(
    `SELECT s.cliente_id, c.name as cliente_name, c.phone as cliente_phone,
            substr(o.enviado_em, 1, 10) as enviado_em
     FROM orcamentos o
     JOIN solicitacoes s ON s.id = o.solicitacao_id AND s.tenant_id = o.tenant_id
     JOIN clientes c ON c.id = s.cliente_id AND c.tenant_id = s.tenant_id
     WHERE o.tenant_id = ? AND o.status = 'enviado' AND s.status = 'orcamento_enviado'
       AND COALESCE(c.nao_receber_whatsapp, 0) = 0
       AND o.enviado_em != ''`,
    [tenant],
  );
  for (const r of orcamentos) {
    if (!r.enviado_em) continue;
    const enviado = new Date(`${r.enviado_em}T12:00:00`);
    const dias = Math.floor((hoje.getTime() - enviado.getTime()) / (1000 * 60 * 60 * 24));
    if (dias < paradoDias) continue;
    if (out.some((x) => x.cliente_id === r.cliente_id)) continue;
    out.push({
      cliente_id: r.cliente_id,
      cliente_name: r.cliente_name,
      cliente_phone: r.cliente_phone,
      ultima_visita: r.enviado_em,
      dias_sem_visita: dias,
      motivo: "orcamento_parado",
    });
  }

  return out.sort((a, b) => b.dias_sem_visita - a.dias_sem_visita);
}
