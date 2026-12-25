/**
 * Endereço (slug) da empresa: quando está em uso e como trocar.
 *
 * Um endereço está EM USO quando qualquer tabela tem linha dele: `tenants`
 * (inclusive como endereço antigo de quem já trocou), `owner_auth`,
 * `tenant_contas`, configurações ou qualquer tabela de dados. Empresas
 * criadas antes do cadastro (setup de PIN antigo, modo piloto) têm
 * `owner_auth` e clientes sem linha em `tenants`: olhar só `tenants`
 * deixava um cadastro novo apagar os dados delas e ficar com o endereço.
 *
 * Endereço em uso: o cadastro escolhe outro, a troca responde 409. Nunca se
 * apaga dado de um endereço em uso. As únicas linhas que podem sobrar num
 * endereço livre são as "soltas" (plano grátis e uso do mês), e só elas são
 * apagadas antes de mover a empresa para lá.
 */
import { get, lote } from "../db.ts";
import { DEFAULT_TENANT } from "./tenancy.ts";

/** Toda tabela com `tenant_id`, menos `tenants` (ver schema.sql). */
export const TABELAS_DO_TENANT = [
  "tenant_contas", "owner_auth", "configuracoes", "tipos_servico", "prestadores", "clientes",
  "solicitacoes", "orcamentos", "orcamento_itens", "visitas", "lembretes_fila",
  "mensagens_agendadas", "mensagem_envios", "tenant_plano", "uso_mensal", "uso_eventos",
];

/** Linhas que podem existir sem dono (plano e uso) e não tornam o endereço ocupado. */
const TABELAS_SOLTAS = ["tenant_plano", "uso_mensal", "uso_eventos"];

/** O tenant existe? `default` (piloto) sempre; os outros, só com linha em `tenants`. */
export async function tenantExiste(tenant: string): Promise<boolean> {
  if (tenant === DEFAULT_TENANT) return true;
  const row = await get<{ ok: number }>("SELECT 1 as ok FROM tenants WHERE tenant_id = ?", [tenant]);
  return !!row;
}

/** O endereço tem dono, dado, ou já foi de alguém? */
export async function slugEmUso(slug: string): Promise<boolean> {
  if (slug === DEFAULT_TENANT) return true;
  const t = await get<{ ok: number }>(
    "SELECT 1 as ok FROM tenants WHERE tenant_id = ? OR slug_anterior = ? LIMIT 1", [slug, slug],
  );
  if (t) return true;
  for (const tabela of TABELAS_DO_TENANT) {
    if (TABELAS_SOLTAS.includes(tabela)) continue;
    const r = await get<{ ok: number }>(`SELECT 1 as ok FROM ${tabela} WHERE tenant_id = ? LIMIT 1`, [slug]);
    if (r) return true;
  }
  // Plano pago num endereço sem empresa não é "solto": é de alguém.
  const pago = await get<{ ok: number }>(
    "SELECT 1 as ok FROM tenant_plano WHERE tenant_id = ? AND plano <> 'gratis' LIMIT 1", [slug],
  );
  return !!pago;
}

/**
 * Move a empresa de `de` para `para` numa transação só. Quem chama já
 * conferiu que `para` não está em uso (`slugEmUso`): aqui só se apagam as
 * linhas soltas de `para` (plano grátis e uso), que bateriam na chave.
 */
export async function moverTenant(de: string, para: string): Promise<void> {
  const stmts: Array<{ sql: string; params: unknown[] }> = [];
  for (const tabela of TABELAS_SOLTAS) {
    const filtro = tabela === "tenant_plano" ? " AND plano = 'gratis'" : "";
    stmts.push({ sql: `DELETE FROM ${tabela} WHERE tenant_id = ?${filtro}`, params: [para] });
  }
  stmts.push({
    sql: "UPDATE tenants SET tenant_id = ?, slug_anterior = ?, slug_trocado_em = datetime('now') WHERE tenant_id = ?",
    params: [para, de, de],
  });
  for (const tabela of TABELAS_DO_TENANT) {
    stmts.push({ sql: `UPDATE ${tabela} SET tenant_id = ? WHERE tenant_id = ?`, params: [para, de] });
  }
  await lote(stmts);
}
