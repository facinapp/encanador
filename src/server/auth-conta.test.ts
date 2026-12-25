/**
 * Correção 1: token da conta valida na guarda do dono.
 * (a) cadastro -> token acessa rota do dono com 200
 * (b) login -> idem
 * (c) token do tenant A não acessa dados do tenant B
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";

function setup() {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, {
      ...init,
      headers: { "content-type": "application/json", ...(headers ?? {}) },
    }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req, sqlite };
}

test("auth conta: cadastro devolve token que acessa rota do dono com 200", async () => {
  const { req, sqlite } = setup();
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "dona@hidro.com", senha: "senha123", nome_empresa: "Hidráulica Norte",
    }),
  });
  assert.equal(cad.res.status, 201, JSON.stringify(cad.body));
  assert.ok(cad.body.token);
  assert.equal(cad.body.tenant, "hidraulica-norte");

  const authRow = sqlite.prepare(
    "SELECT pin_hash, jwt_secret FROM owner_auth WHERE tenant_id = ?",
  ).get("hidraulica-norte") as { pin_hash: string; jwt_secret: string } | undefined;
  assert.ok(authRow);
  assert.equal(authRow.pin_hash, "");
  assert.ok(authRow.jwt_secret.length >= 16);

  const me = await req("/api/owner/me", undefined, {
    authorization: `Bearer ${cad.body.token}`,
  });
  assert.equal(me.res.status, 200, JSON.stringify(me.body));
  assert.equal(me.body.tenant, "hidraulica-norte");

  const resumo = await req("/api/owner/resumo", undefined, {
    authorization: `Bearer ${cad.body.token}`,
  });
  assert.equal(resumo.res.status, 200, JSON.stringify(resumo.body));
  assert.equal(resumo.body.shopName, "Hidráulica Norte");
});

test("auth conta: login devolve token que acessa rota do dono com 200", async () => {
  const { req } = setup();
  await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "dono@eletro.com", senha: "abc12345", nome_empresa: "Eletro Sul",
    }),
  });
  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dono@eletro.com", senha: "abc12345" }),
  });
  assert.equal(login.res.status, 200, JSON.stringify(login.body));
  assert.ok(login.body.token);
  assert.equal(login.body.tenant, "eletro-sul");

  const settings = await req("/api/settings", undefined, {
    authorization: `Bearer ${login.body.token}`,
  });
  assert.equal(settings.res.status, 200, JSON.stringify(settings.body));
  assert.equal(settings.body.nome, "Eletro Sul");
});

test("auth conta: token do tenant A não acessa dados do tenant B", async () => {
  const { req } = setup();
  const a = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "a@empresa.com", senha: "senha123", nome_empresa: "Empresa Alfa",
    }),
  });
  const b = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "b@empresa.com", senha: "senha123", nome_empresa: "Empresa Beta",
    }),
  });
  assert.equal(a.res.status, 201);
  assert.equal(b.res.status, 201);

  const tiposB = await req(`/api/public/tipos-servico?tenant=${b.body.tenant}`);
  const tipoB = tiposB.body.tipos[0];
  assert.ok(tipoB);

  const createdB = await req(`/api/public/solicitacoes?tenant=${b.body.tenant}`, {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente Beta", telefone: "(81) 98888-7777",
      tipo_servico_id: tipoB.id, endereco: "Rua Beta, 10 - Centro",
      descricao_problema: "Vazamento no banheiro da Beta",
    }),
  });
  assert.equal(createdB.res.status, 201, JSON.stringify(createdB.body));

  // Header de outro tenant com token A → 401 (isolamento estrito).
  const cross = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${a.body.token}`,
    "x-facin-tenant": b.body.tenant,
  });
  assert.equal(cross.res.status, 401);

  const listaA = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${a.body.token}`,
  });
  assert.equal(listaA.res.status, 200, JSON.stringify(listaA.body));
  assert.equal(listaA.body.solicitacoes.length, 0);

  const listaB = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${b.body.token}`,
  });
  assert.equal(listaB.res.status, 200);
  assert.equal(listaB.body.solicitacoes.length, 1);
  assert.equal(listaB.body.solicitacoes[0].identifier, createdB.body.identifier);
});

test("auth conta: login recria owner_auth ausente e o token passa a validar", async () => {
  const { req, sqlite } = setup();
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "recria@teste.com", senha: "senha123", nome_empresa: "Recria Auth",
    }),
  });
  assert.equal(cad.res.status, 201);
  sqlite.prepare("DELETE FROM owner_auth WHERE tenant_id = ?").run(cad.body.tenant);

  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "recria@teste.com", senha: "senha123" }),
  });
  assert.equal(login.res.status, 200);
  const me = await req("/api/owner/me", undefined, {
    authorization: `Bearer ${login.body.token}`,
  });
  assert.equal(me.res.status, 200);
  assert.equal(me.body.tenant, "recria-auth");
});
