-- PLG: plano por tenant, uso mensal da métrica e registro idempotente.
-- Aplicar com `wrangler d1 migrations apply db-encanador`.
-- Tudo IF NOT EXISTS: seguro em bancos criados pelo schema.sql.

CREATE TABLE IF NOT EXISTS tenant_plano (
  tenant_id TEXT PRIMARY KEY,
  plano TEXT NOT NULL DEFAULT 'gratis' CHECK (plano IN ('gratis', 'pago')),
  ativado_em TEXT NOT NULL DEFAULT '',
  valido_ate TEXT NOT NULL DEFAULT '',
  origem TEXT NOT NULL DEFAULT 'manual',
  usuarios_extra INTEGER NOT NULL DEFAULT 0,
  observacao TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now'))
);

-- mes = AAAA-MM em America/Sao_Paulo.
CREATE TABLE IF NOT EXISTS uso_mensal (
  tenant_id TEXT NOT NULL,
  mes TEXT NOT NULL,
  metrica TEXT NOT NULL,
  quantidade INTEGER NOT NULL DEFAULT 0,
  teto_atingido_em TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, mes, metrica)
);

-- Um registro concluído conta uma única vez (chave por tenant e registro).
CREATE TABLE IF NOT EXISTS uso_eventos (
  tenant_id TEXT NOT NULL,
  metrica TEXT NOT NULL,
  registro_id INTEGER NOT NULL,
  mes TEXT NOT NULL,
  concluido_em TEXT NOT NULL,
  PRIMARY KEY (tenant_id, metrica, registro_id)
);
