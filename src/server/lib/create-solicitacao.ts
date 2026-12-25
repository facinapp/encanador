/**
 * Criação de solicitação pública — a regra de negócio central do encanador.
 *
 * Valida: tipo de serviço, endereço, descrição do problema, nome e
 * telefone com DDD. E-mail é opcional. Resolve o cliente pelo telefone
 * (cria quando não existe). A solicitação nasce com número próprio por
 * empresa (SOL-N) e status "solicitada".
 *
 * Pedido da página pública com o telefone de um cliente já cadastrado NÃO
 * mexe no cadastro dele (nome, endereço, e-mail): quem digitou pode não
 * ser ele, e o técnico iria ao endereço errado. O endereço do pedido fica
 * só na solicitação; um nome diferente do cadastro vai para as
 * observações, para o dono conferir. Pelo painel, o dono atualiza o cliente.
 */
import { get, run } from "../db.ts";
import { telefoneBR, isValidPhoneBR } from "../../shared/format.ts";
import { nextSolicitacaoIdentifier } from "./identifiers.ts";

export interface CreateSolicitacaoInput {
  tenant: string;
  nome: string;
  telefone: string;
  email?: string;
  tipoServicoId: number;
  endereco: string;
  descricaoProblema: string;
  origem?: string;
  /**
   * Chamado depois de validar tudo e antes de gravar qualquer linha (a rota
   * pública conta o limite aqui, para erro de formulário não pesar).
   * Devolve uma mensagem para recusar com 429, ou null para seguir.
   */
  antesDeGravar?: () => Promise<string | null>;
}

export interface CreateSolicitacaoResult {
  ok: boolean;
  error?: string;
  /** 429 quando `antesDeGravar` recusou; senão erro de formulário (400). */
  status?: 400 | 429;
  solicitacaoId?: number;
  identifier?: string;
  clienteId?: number;
}

export async function createSolicitacao(
  input: CreateSolicitacaoInput,
): Promise<CreateSolicitacaoResult> {
  const tenant = input.tenant;
  const nome = (input.nome ?? "").trim();
  const telefone = telefoneBR(input.telefone ?? "");
  const endereco = (input.endereco ?? "").trim();
  const descricao = (input.descricaoProblema ?? "").trim();

  if (nome.length < 2) return { ok: false, error: "Informe o nome completo." };
  if (!isValidPhoneBR(telefone)) return { ok: false, error: "Informe o telefone com DDD." };
  if (!Number.isInteger(input.tipoServicoId) || input.tipoServicoId <= 0) {
    return { ok: false, error: "Escolha o tipo de serviço." };
  }
  if (endereco.length < 5) return { ok: false, error: "Informe o endereço completo." };
  if (descricao.length < 5) return { ok: false, error: "Descreva o problema com mais detalhes." };

  const tipo = await get<{ id: number; nome: string; ativo: number }>(
    "SELECT id, nome, ativo FROM tipos_servico WHERE id = ? AND tenant_id = ?",
    [input.tipoServicoId, tenant],
  );
  if (!tipo || tipo.ativo !== 1) return { ok: false, error: "Tipo de serviço não encontrado." };

  if (input.antesDeGravar) {
    const recusa = await input.antesDeGravar();
    if (recusa) return { ok: false, status: 429, error: recusa };
  }

  let cliente = await get<{ id: number; name: string }>(
    "SELECT id, name FROM clientes WHERE tenant_id = ? AND phone = ?",
    [tenant, telefone],
  );
  if (!cliente) {
    const res = await run(
      "INSERT INTO clientes (tenant_id, name, email, phone, endereco_padrao) VALUES (?, ?, ?, ?, ?)",
      [tenant, nome, (input.email ?? "").trim(), telefone, endereco],
    );
    cliente = { id: Number(res.lastInsertRowid), name: nome };
  } else if (input.origem === "painel") {
    await run(
      "UPDATE clientes SET name = ?, endereco_padrao = ?, email = CASE WHEN ? != '' THEN ? ELSE email END, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
      [nome, endereco, (input.email ?? "").trim(), (input.email ?? "").trim(), cliente.id, tenant],
    );
  }

  const observacoes = input.origem !== "painel" && cliente.name.trim().toLowerCase() !== nome.toLowerCase()
    ? `Nome informado no pedido: ${nome.slice(0, 80)}`
    : "";

  const identifier = await nextSolicitacaoIdentifier(tenant);
  const res = await run(
    `INSERT INTO solicitacoes (
       tenant_id, identifier, cliente_id, tipo_servico_id, endereco, descricao_problema,
       status, status_em, origem, observacoes
     ) VALUES (?, ?, ?, ?, ?, ?, 'solicitada', datetime('now'), ?, ?)`,
    [
      tenant, identifier, cliente.id, tipo.id, endereco, descricao,
      input.origem ?? "solicitacao_publica", observacoes,
    ],
  );

  return {
    ok: true,
    solicitacaoId: Number(res.lastInsertRowid),
    identifier,
    clienteId: cliente.id,
  };
}
