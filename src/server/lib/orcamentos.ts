/**
 * Orçamentos — itens, total, validade e abatimento da taxa de visita.
 *
 * Quando o cliente aprova, a taxa de visita cobrada na visita técnica
 * é abatida do total do serviço. O abatimento aparece no orçamento e
 * no caixa, sem conta escondida.
 */
import { get, query, run } from "../db.ts";
import { getSettings } from "./settings.ts";
import { calcularSinal } from "./retencao.ts";
import { buildPixPayload } from "./pix.ts";
import { canTransition, getSolicitacao, setStatus } from "./solicitacoes.ts";
import { registrarConclusao } from "./plano.ts";

export interface OrcamentoItemInput {
  descricao: string;
  quantidade: number;
  valor_unitario: number;
  tipo: "mao_de_obra" | "material";
}

export interface OrcamentoRow {
  id: number;
  solicitacao_id: number;
  validade_ate: string;
  total: number;
  taxa_visita_abatimento: number;
  status: string;
  enviado_em: string;
  respondido_em: string;
}

export interface OrcamentoItemRow {
  id: number;
  orcamento_id: number;
  descricao: string;
  quantidade: number;
  valor_unitario: number;
  tipo: string;
}

export function calcularTotalItens(itens: OrcamentoItemInput[]): number {
  let total = 0;
  for (const item of itens) {
    const q = Number(item.quantidade) || 0;
    const v = Number(item.valor_unitario) || 0;
    total += q * v;
  }
  return Math.round(total * 100) / 100;
}

/** Total a cobrar do cliente: itens menos abatimento da taxa de visita. */
export function totalComAbatimento(totalItens: number, abatimento: number): number {
  return Math.round(Math.max(0, totalItens - abatimento) * 100) / 100;
}

function validadeAte(dias: number, agora: Date = new Date()): string {
  const d = new Date(agora.getTime());
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export async function criarOrcamento(
  tenant: string,
  solicitacaoId: number,
  itens: OrcamentoItemInput[],
): Promise<{ ok: boolean; error?: string; orcamento?: OrcamentoRow }> {
  if (!Array.isArray(itens) || itens.length === 0) {
    return { ok: false, error: "Informe ao menos um item no orçamento." };
  }
  for (const item of itens) {
    if (!(item.descricao ?? "").trim()) return { ok: false, error: "Cada item precisa de descrição." };
    if (!(Number(item.quantidade) > 0)) return { ok: false, error: "Quantidade inválida." };
    if (!(Number(item.valor_unitario) >= 0)) return { ok: false, error: "Valor inválido." };
    if (item.tipo !== "mao_de_obra" && item.tipo !== "material") {
      return { ok: false, error: "Tipo do item deve ser mão de obra ou material." };
    }
  }
  const solicitacao = await getSolicitacao(tenant, solicitacaoId);
  if (!solicitacao) return { ok: false, error: "Solicitação não encontrada." };
  if (!["solicitada", "orcamento_enviado", "aprovada"].includes(solicitacao.status)) {
    return { ok: false, error: "Não dá para orçar nesta etapa." };
  }

  const settings = await getSettings(tenant);
  const totalItens = calcularTotalItens(itens);
  // Abatimento = taxa já cobrada na visita técnica (se houver).
  const abatimento = Math.min(solicitacao.taxa_visita_cobrada, totalItens);
  const total = totalComAbatimento(totalItens, abatimento);

  const res = await run(
    `INSERT INTO orcamentos (tenant_id, solicitacao_id, validade_ate, total, taxa_visita_abatimento, status)
     VALUES (?, ?, ?, ?, ?, 'rascunho')`,
    [tenant, solicitacaoId, validadeAte(settings.validade_orcamento_dias), total, abatimento],
  );
  const orcamentoId = Number(res.lastInsertRowid);
  for (const item of itens) {
    await run(
      `INSERT INTO orcamento_itens (tenant_id, orcamento_id, descricao, quantidade, valor_unitario, tipo)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tenant, orcamentoId, item.descricao.trim(), item.quantidade, item.valor_unitario, item.tipo],
    );
  }
  const orcamento = await getOrcamento(tenant, orcamentoId);
  return { ok: true, orcamento: orcamento! };
}

export async function getOrcamento(tenant: string, id: number): Promise<OrcamentoRow | null> {
  return (await get<OrcamentoRow>(
    "SELECT * FROM orcamentos WHERE id = ? AND tenant_id = ?", [id, tenant],
  )) ?? null;
}

export async function listOrcamentos(tenant: string, solicitacaoId?: number): Promise<OrcamentoRow[]> {
  if (solicitacaoId) {
    return query<OrcamentoRow>(
      "SELECT * FROM orcamentos WHERE tenant_id = ? AND solicitacao_id = ? ORDER BY id DESC",
      [tenant, solicitacaoId],
    );
  }
  return query<OrcamentoRow>(
    "SELECT * FROM orcamentos WHERE tenant_id = ? ORDER BY id DESC LIMIT 200",
    [tenant],
  );
}

export async function listItens(tenant: string, orcamentoId: number): Promise<OrcamentoItemRow[]> {
  return query<OrcamentoItemRow>(
    "SELECT * FROM orcamento_itens WHERE tenant_id = ? AND orcamento_id = ? ORDER BY id",
    [tenant, orcamentoId],
  );
}

/** Marca o orçamento como enviado e avança a solicitação. */
export async function enviarOrcamento(tenant: string, orcamentoId: number): Promise<{ ok: boolean; error?: string }> {
  const orcamento = await getOrcamento(tenant, orcamentoId);
  if (!orcamento) return { ok: false, error: "Orçamento não encontrado." };
  if (orcamento.status !== "rascunho" && orcamento.status !== "enviado") {
    return { ok: false, error: "Este orçamento já foi respondido." };
  }
  const solicitacao = await getSolicitacao(tenant, orcamento.solicitacao_id);
  if (!solicitacao) return { ok: false, error: "Solicitação não encontrada." };
  if (!canTransition(solicitacao.status, "orcamento_enviado") && solicitacao.status !== "orcamento_enviado") {
    return { ok: false, error: `Não dá para enviar orçamento a partir de ${solicitacao.status}.` };
  }
  await run(
    `UPDATE orcamentos SET status = 'enviado', enviado_em = datetime('now'), updated_at = datetime('now')
     WHERE id = ? AND tenant_id = ?`,
    [orcamentoId, tenant],
  );
  if (solicitacao.status === "solicitada") {
    await setStatus(tenant, solicitacao.id, "orcamento_enviado");
  }
  await registrarConclusao(tenant, orcamentoId);
  return { ok: true };
}

export async function responderOrcamento(
  tenant: string,
  orcamentoId: number,
  resposta: "aprovado" | "recusado",
  env: Record<string, unknown>,
  pedirSinal = false,
): Promise<{ ok: boolean; error?: string; sinal_valor?: number; sinal_status?: string; pix_payload?: string }> {
  const orcamento = await getOrcamento(tenant, orcamentoId);
  if (!orcamento) return { ok: false, error: "Orçamento não encontrado." };
  if (orcamento.status !== "enviado" && orcamento.status !== "rascunho") {
    return { ok: false, error: "Este orçamento já foi respondido." };
  }
  const solicitacao = await getSolicitacao(tenant, orcamento.solicitacao_id);
  if (!solicitacao) return { ok: false, error: "Solicitação não encontrada." };

  if (resposta === "recusado") {
    if (!canTransition(solicitacao.status, "recusada") && solicitacao.status !== "orcamento_enviado") {
      // Permite recusar também de solicitada se o orçamento foi criado.
      if (!["solicitada", "orcamento_enviado"].includes(solicitacao.status)) {
        return { ok: false, error: `Não dá para recusar a partir de ${solicitacao.status}.` };
      }
    }
    await run(
      `UPDATE orcamentos SET status = 'recusado', respondido_em = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND tenant_id = ?`,
      [orcamentoId, tenant],
    );
    await setStatus(tenant, solicitacao.id, "recusada");
    return { ok: true };
  }

  // Aprovado
  if (!canTransition(solicitacao.status, "aprovada") && solicitacao.status !== "orcamento_enviado" && solicitacao.status !== "solicitada") {
    return { ok: false, error: `Não dá para aprovar a partir de ${solicitacao.status}.` };
  }

  const settings = await getSettings(tenant);
  let sinalValor = 0;
  let sinalStatus = "isento";
  let pixPayload = "";
  if (pedirSinal) {
    sinalValor = calcularSinal(settings.sinal_tipo, settings.sinal_valor, orcamento.total);
    const pixChave = typeof env.FACIN_PIX_CHAVE === "string" ? env.FACIN_PIX_CHAVE : "";
    const pixNome = typeof env.FACIN_PIX_NOME === "string" ? env.FACIN_PIX_NOME : "";
    const pixCidade = typeof env.FACIN_PIX_CIDADE === "string" ? env.FACIN_PIX_CIDADE : "";
    if (sinalValor > 0 && pixChave && pixNome && pixCidade) {
      pixPayload = buildPixPayload({ chave: pixChave, nome: pixNome, cidade: pixCidade, valor: sinalValor });
      sinalStatus = "pendente";
    } else if (sinalValor > 0) {
      // Sem chave Pix real: sinal isento e registrado.
      sinalStatus = "isento";
    }
  }

  await run(
    `UPDATE orcamentos SET status = 'aprovado', respondido_em = datetime('now'), updated_at = datetime('now')
     WHERE id = ? AND tenant_id = ?`,
    [orcamentoId, tenant],
  );
  await setStatus(tenant, solicitacao.id, "aprovada", {
    total: orcamento.total,
    taxa_visita_abatida: orcamento.taxa_visita_abatimento,
    sinal_valor: sinalValor,
    sinal_status: sinalStatus,
    sinal_pix: pixPayload,
  });

  return { ok: true, sinal_valor: sinalValor, sinal_status: sinalStatus, pix_payload: pixPayload };
}

/** Mensagem pronta de orçamento para o wa.me. */
export function mensagemOrcamento(opts: {
  shopName: string;
  clientName: string;
  identifier: string;
  total: number;
  abatimento: number;
  validadeAte: string;
}): string {
  const { formatBRL, formatISODateBR, primeiroNome } = {
    formatBRL: (v: number) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
    formatISODateBR: (iso: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
      return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
    },
    primeiroNome: (n: string) => (n ?? "").trim().split(/\s+/)[0] ?? "",
  };
  const abat = opts.abatimento > 0
    ? ` Já descontamos a taxa de visita (${formatBRL(opts.abatimento)}).`
    : "";
  return (
    `Oi, ${primeiroNome(opts.clientName)}! Aqui é da ${opts.shopName}. ` +
    `Segue o orçamento da solicitação ${opts.identifier}: ${formatBRL(opts.total)}.${abat} ` +
    `Válido até ${formatISODateBR(opts.validadeAte)}. Pode confirmar por aqui.`
  );
}
