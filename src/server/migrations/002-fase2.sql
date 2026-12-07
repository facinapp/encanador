-- Fase 2 (estúdio): auth do dono no D1, configurações, folgas,
-- comissão por professor e forma de pagamento no agendamento.
--
-- Para bancos NOVOS, schema.sql já cria tudo. Para bancos EXISTENTES
-- (staging/produção), aplicar estas instruções na ordem, uma por vez.
-- O erro "duplicate column name" numa instrução ALTER significa que ela
-- já foi aplicada — pode ignorar.
CREATE TABLE IF NOT EXISTS owner_auth (
  tenant_id TEXT PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  jwt_secret TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS configuracoes (
  tenant_id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  endereco TEXT NOT NULL DEFAULT '',
  antecedencia_minima_min INTEGER NOT NULL DEFAULT 60,
  intervalo_min INTEGER NOT NULL DEFAULT 30,
  horarios TEXT NOT NULL DEFAULT '{}',
  lembrete_janelas TEXT NOT NULL DEFAULT '[1440,120]',
  retorno_dias INTEGER NOT NULL DEFAULT 30,
  sinal_tipo TEXT NOT NULL DEFAULT 'nenhum',
  sinal_valor REAL NOT NULL DEFAULT 0,
  assinatura_nome TEXT NOT NULL DEFAULT '',
  assinatura_preco REAL NOT NULL DEFAULT 0,
  assinatura_aulas_mes INTEGER NOT NULL DEFAULT 0,
  assinatura_ativo INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS folgas_professor (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  professor_id INTEGER NOT NULL REFERENCES professores(id) ON DELETE CASCADE,
  dia_semana INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_configuracoes_tenant ON configuracoes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_folgas_tenant_professor ON folgas_professor(tenant_id, professor_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_folgas_unica ON folgas_professor(tenant_id, professor_id, dia_semana);
ALTER TABLE professores ADD COLUMN comissao_percent REAL NOT NULL DEFAULT 0;
ALTER TABLE agendamentos ADD COLUMN forma_pagamento TEXT DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN comissao_valor REAL NOT NULL DEFAULT 0;
