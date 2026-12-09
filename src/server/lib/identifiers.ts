/**
 * Identificadores de solicitação — `SOL-N` por empresa (SOL-1, SOL-2, ...).
 *
 * O contador vive em `_meta` com chave por tenant
 * (`solicitacao_counter:<tenant>`); o prefixo vive em `_meta`
 * (`solicitacao_prefix`).
 */
import { get, run } from "../db.ts";

/** Próximo identificador de solicitação para o tenant. */
export async function nextSolicitacaoIdentifier(tenant: string): Promise<string> {
  const row = await get<{ value: string }>(
    "SELECT value FROM _meta WHERE key = 'solicitacao_prefix'",
  );
  const prefix = row?.value || "SOL";
  const counterKey = `solicitacao_counter:${tenant}`;
  const counter = await get<{ value: string }>(
    "SELECT value FROM _meta WHERE key = ?",
    [counterKey],
  );
  const next = (Number(counter?.value ?? 0) || 0) + 1;
  await run(
    "INSERT INTO _meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [counterKey, String(next)],
  );
  return `${prefix}-${next}`;
}
