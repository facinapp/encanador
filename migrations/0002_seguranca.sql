-- Segurança antes da venda no thelinkpays (24/12/2026).
--
-- Para bancos NOVOS, src/server/schema.sql já cria tudo. Para o D1 que já
-- existe: wrangler d1 migrations apply db-encanador --remote
-- (ANTES do merge: o merge na main publica o Worker que já lê estas colunas).
--
-- O que muda:
--  - Pix por empresa (antes vinha de FACIN_PIX_* do Worker, igual para todas
--    as empresas). O tenant piloto `default` continua com o Pix do Worker até
--    cadastrar o próprio; as outras empresas cadastram o delas em Ajustes.
--  - Troca de endereço registrada (só uma vez, antes do plano pago).
--  - Endereço antigo reservado depois da troca (slug_anterior).
--  - Toda empresa com acesso (owner_auth ou conta) ganha a linha em `tenants`
--    que faltava (as criadas pelo setup de PIN antigo não tinham). Sem ela,
--    a página pública da empresa responde 404 e ela não troca de endereço
--    nem recebe o plano pelo suporte. O piloto `default` fica de fora.
--  - Tabela de tentativas para o limite de login e cadastro.
--  - Contador único de SOL-N (lib/identifiers.ts), alinhado ao maior número
--    já usado na primeira solicitação depois do deploy.
ALTER TABLE configuracoes ADD COLUMN pix_chave TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_nome TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_cidade TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN slug_anterior TEXT NOT NULL DEFAULT '';
INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp, slug_trocado_em, slug_anterior) SELECT tenant_id, '', '', '', '' FROM owner_auth WHERE tenant_id <> 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp, slug_trocado_em, slug_anterior) SELECT DISTINCT tenant_id, nome, '', '', '' FROM tenant_contas WHERE tenant_id <> 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL DEFAULT 0, janela_inicio INTEGER NOT NULL DEFAULT 0, bloqueado_ate INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO _meta (key, value) VALUES ('solicitacao_counter', '0');
