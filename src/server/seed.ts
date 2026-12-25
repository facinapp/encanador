/**
 * Seed do piloto encanador — dados de exemplo em PT-BR, sem dado real.
 *
 * Tipos de serviço (hidráulica e elétrica), 3 técnicos e clientes de
 * exemplo. O seed só insere quando a tabela está vazia no D1 inteiro
 * (piloto) ou quando o tenant novo não tem prestadores (seedTenant).
 * Sample data must never fail a request; retry on the next one.
 */
import { get, lote, query, run } from "./db.ts";

/** [id, nome, descricao, area, pede_visita_tecnica] */
const TIPOS_SERVICO: ReadonlyArray<readonly [number, string, string, string, number]> = [
  [1, "Vazamento", "Localização e reparo de vazamento em canos e conexões.", "hidraulica", 1],
  [2, "Desentupimento", "Desentupimento de pia, ralo, vaso ou caixa de gordura.", "hidraulica", 0],
  [3, "Instalação de chuveiro", "Troca ou instalação de chuveiro elétrico ou a gás.", "hidraulica", 1],
  [4, "Troca de torneira", "Troca de torneira de pia, tanque ou jardim.", "hidraulica", 0],
  [5, "Instalação de caixa d'água", "Instalação ou troca de caixa d'água e tubulação.", "hidraulica", 1],
  [6, "Quadro elétrico", "Revisão, troca ou instalação de quadro de disjuntores.", "eletrica", 1],
  [7, "Tomadas e interruptores", "Instalação ou troca de tomadas e interruptores.", "eletrica", 0],
  [8, "Instalação de ventilador de teto", "Instalação elétrica e fixação de ventilador de teto.", "eletrica", 1],
];

/** [id, name, email, area, color] */
const PRESTADORES: ReadonlyArray<readonly [number, string, string, string, string]> = [
  [1, "Marcos Oliveira", "", "hidraulica", "#12663D"],
  [2, "André Souza", "", "eletrica", "#0D4F2F"],
  [3, "Paulo Henrique Costa", "", "ambas", "#78440A"],
];

/** [id, name, email, phone, endereco_padrao] */
const CLIENTES: ReadonlyArray<readonly [number, string, string, string, string]> = [
  [1, "Ana Souza", "", "81999112233", "Rua das Acácias, 120 — Boa Viagem"],
  [2, "Bruno Almeida", "", "81988223344", "Av. Norte, 450 apto 302 — Casa Amarela"],
  [3, "Carla Mendes", "", "81977334455", "Rua do Sol, 88 — Recife Antigo"],
  [4, "Diego Ferreira", "", "81966445566", "Rua das Palmeiras, 15 — Parnamirim"],
];

async function seedIfEmpty(
  table: string,
  cols: string[],
  rows: ReadonlyArray<readonly unknown[]>,
): Promise<void> {
  const row = await get<{ count: number }>(`SELECT COUNT(*) as count FROM ${table}`);
  if ((row?.count ?? 0) > 0) return;
  const placeholders = cols.map(() => "?").join(", ");
  for (const values of rows) {
    await run(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`, [...values]);
  }
}

export async function ensureSeeded(): Promise<void> {
  try {
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('solicitacao_prefix', 'SOL')");
    await seedIfEmpty(
      "tipos_servico",
      ["id", "nome", "descricao", "area", "pede_visita_tecnica"],
      TIPOS_SERVICO,
    );
    await seedIfEmpty(
      "prestadores",
      ["id", "name", "email", "area", "color"],
      PRESTADORES,
    );
    await seedIfEmpty(
      "clientes",
      ["id", "name", "email", "phone", "endereco_padrao"],
      CLIENTES,
    );
    // Configurações do piloto default (taxa de visita R$ 80).
    const cfg = await get<{ count: number }>(
      "SELECT COUNT(*) as count FROM configuracoes WHERE tenant_id = 'default'",
    );
    if ((cfg?.count ?? 0) === 0) {
      await run(
        `INSERT INTO configuracoes (tenant_id, nome, taxa_visita, validade_orcamento_dias)
         VALUES ('default', 'Encanador Piloto', 80, 7)`,
      );
    }
  } catch {
    // Sample data must never fail a request; retry on the next one.
  }
}

/**
 * Seed de um tenant novo (cadastro): os mesmos tipos de serviço e
 * técnicos de exemplo do piloto, com o tenant_id do novo tenant e ids
 * próprios (autoincremento). Idempotente: se o tenant já tem
 * prestadores, não faz nada.
 */
export async function seedTenant(tenant: string): Promise<void> {
  const existing = await get<{ count: number }>(
    "SELECT COUNT(*) as count FROM prestadores WHERE tenant_id = ?", [tenant],
  );
  if ((existing?.count ?? 0) > 0) return;
  const tenantRow = await get<{ nome: string }>(
    "SELECT nome FROM tenants WHERE tenant_id = ?", [tenant],
  ).catch(() => null);
  await lote(instrucoesDoSeed(tenant, tenantRow?.nome?.trim() || ""));
}

/**
 * As instruções do seed de um tenant novo, para rodar num lote só (o
 * cadastro junta com a conta, o tenant e o owner_auth: uma ida ao D1).
 */
export function instrucoesDoSeed(tenant: string, nomeEmpresa: string): Array<{ sql: string; params: unknown[] }> {
  const stmts: Array<{ sql: string; params: unknown[] }> = [];
  for (const [, nome, descricao, area, pedeVisita] of TIPOS_SERVICO) {
    stmts.push({
      sql: `INSERT INTO tipos_servico (tenant_id, nome, descricao, area, pede_visita_tecnica)
       VALUES (?, ?, ?, ?, ?)`,
      params: [tenant, nome, descricao, area, pedeVisita],
    });
  }
  for (const [, name, email, area, color] of PRESTADORES) {
    stmts.push({
      sql: "INSERT INTO prestadores (tenant_id, name, email, area, color) VALUES (?, ?, ?, ?, ?)",
      params: [tenant, name, email, area, color],
    });
  }
  stmts.push({
    sql: `INSERT OR IGNORE INTO configuracoes (tenant_id, nome, taxa_visita, validade_orcamento_dias)
     VALUES (?, ?, 80, 7)`,
    params: [tenant, nomeEmpresa],
  });
  if (nomeEmpresa) {
    stmts.push({
      sql: "UPDATE configuracoes SET nome = CASE WHEN nome = '' THEN ? ELSE nome END WHERE tenant_id = ?",
      params: [nomeEmpresa, tenant],
    });
  }
  stmts.push({
    sql: "INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp) VALUES (?, ?, '')",
    params: [tenant, nomeEmpresa],
  });
  return stmts;
}

export async function listPrestadores(tenant: string): Promise<unknown[]> {
  return query("SELECT * FROM prestadores WHERE tenant_id = ? ORDER BY name", [tenant]);
}
