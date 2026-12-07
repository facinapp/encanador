-- Fase 3 (estúdio): WhatsApp MANUAL (fila de confirmação/lembrete, sem
-- API e sem envio automático), retenção (sinal via Pix, assinatura,
-- venda de produtos, retorno) e cadastro de estúdios (tenants).
--
-- Para bancos NOVOS, schema.sql já cria tudo. Para bancos EXISTENTES
-- (staging/produção), aplicar estas instruções na ordem, uma por vez.
-- O erro "duplicate column name" numa instrução ALTER significa que ela
-- já foi aplicada — pode ignorar.
CREATE TABLE IF NOT EXISTS lembretes_fila (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  agendamento_id INTEGER NOT NULL REFERENCES agendamentos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL DEFAULT 'lembrete',
  janela_min INTEGER,
  mensagem TEXT NOT NULL DEFAULT '',
  enviar_apos TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente',
  enviado_em TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lembretes_fila_unico
  ON lembretes_fila(tenant_id, agendamento_id, tipo, janela_min);
CREATE INDEX IF NOT EXISTS idx_lembretes_fila_tenant ON lembretes_fila(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_lembretes_fila_apt ON lembretes_fila(agendamento_id);
CREATE TABLE IF NOT EXISTS agendamento_produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  agendamento_id INTEGER NOT NULL REFERENCES agendamentos(id) ON DELETE CASCADE,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  quantidade INTEGER NOT NULL DEFAULT 1,
  preco_unitario REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_agendamento_produtos_tenant ON agendamento_produtos(tenant_id, agendamento_id);
CREATE TABLE IF NOT EXISTS assinatura_pagamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  aluno_id INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  mes TEXT NOT NULL DEFAULT '',
  valor REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assinatura_pagamentos_tenant ON assinatura_pagamentos(tenant_id, aluno_id);
CREATE TABLE IF NOT EXISTS tenant_contas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL DEFAULT '',
  senha_hash TEXT NOT NULL DEFAULT '',
  google_sub TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tenant_contas_tenant ON tenant_contas(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_contas_google ON tenant_contas(google_sub);
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS mensagens_agendadas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  titulo TEXT NOT NULL DEFAULT '',
  mensagem TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'manual',
  enviar_apos TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'agendada',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS mensagem_envios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  mensagem_id INTEGER NOT NULL REFERENCES mensagens_agendadas(id) ON DELETE CASCADE,
  aluno_id INTEGER NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pendente',
  enviado_em TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mensagem_envios_tenant ON mensagem_envios(tenant_id, mensagem_id);
ALTER TABLE alunos ADD COLUMN nao_receber_whatsapp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alunos ADD COLUMN assinante INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alunos ADD COLUMN assinatura_desde TEXT DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN sinal_valor REAL NOT NULL DEFAULT 0;
ALTER TABLE agendamentos ADD COLUMN sinal_status TEXT NOT NULL DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN sinal_pix TEXT DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN lembrete_janelas TEXT NOT NULL DEFAULT '[1440,120]';
ALTER TABLE configuracoes ADD COLUMN retorno_dias INTEGER NOT NULL DEFAULT 30;
ALTER TABLE configuracoes ADD COLUMN sinal_tipo TEXT NOT NULL DEFAULT 'nenhum';
ALTER TABLE configuracoes ADD COLUMN sinal_valor REAL NOT NULL DEFAULT 0;
ALTER TABLE configuracoes ADD COLUMN assinatura_nome TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN assinatura_preco REAL NOT NULL DEFAULT 0;
ALTER TABLE configuracoes ADD COLUMN assinatura_aulas_mes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE configuracoes ADD COLUMN assinatura_ativo INTEGER NOT NULL DEFAULT 0;
