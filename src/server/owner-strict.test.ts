/**
 * requireOwnerStrict aceita só o token da conta/PIN do próprio tenant. As
 * variáveis antigas do Cloudflare Access (CF_ACCESS_*) ficam no ambiente
 * destes testes de propósito: não abrem nada e não atrapalham; sem
 * credencial = 401.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";

const ACCESS_ENV = {
  CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
  CF_ACCESS_AUD: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
};

function setup(envExtra: Record<string, unknown> = {}) {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...envExtra };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, {
      ...init,
      headers: { "content-type": "application/json", ...(headers ?? {}) },
    }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req };
}

test("owner-strict: login (conta) → /api/owner/solicitacoes = 200 sem header Access", async () => {
  const { req } = setup(ACCESS_ENV);
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "dona@strict.com", senha: "senha123", nome_empresa: "Strict Norte",
    }),
  });
  assert.equal(cad.res.status, 201, JSON.stringify(cad.body));
  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@strict.com", senha: "senha123" }),
  });
  assert.equal(login.res.status, 200);
  assert.ok(login.body.token);

  const lista = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${login.body.token}`,
  });
  assert.equal(lista.res.status, 200, JSON.stringify(lista.body));
  assert.ok(Array.isArray(lista.body.solicitacoes));

  const me = await req("/api/owner/me", undefined, {
    authorization: `Bearer ${login.body.token}`,
  });
  assert.equal(me.res.status, 200);
  assert.equal(me.body.tenant, "strict-norte");
});

test("owner-strict: sem token → 401 com Access configurado", async () => {
  const { req } = setup(ACCESS_ENV);
  const resumo = await req("/api/owner/resumo");
  assert.equal(resumo.res.status, 401);
  const solicitacoes = await req("/api/owner/solicitacoes");
  assert.equal(solicitacoes.res.status, 401);
  const me = await req("/api/owner/me");
  assert.equal(me.res.status, 401);
});

test("owner-strict: token de outro tenant → 401", async () => {
  const { req } = setup(ACCESS_ENV);
  const a = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "a@strict.com", senha: "senha123", nome_empresa: "Empresa Alfa Strict",
    }),
  });
  const b = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "b@strict.com", senha: "senha123", nome_empresa: "Empresa Beta Strict",
    }),
  });
  assert.equal(a.res.status, 201);
  assert.equal(b.res.status, 201);

  const cross = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${a.body.token}`,
    "x-facin-tenant": b.body.tenant,
  });
  assert.equal(cross.res.status, 401);

  const ok = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${a.body.token}`,
    "x-facin-tenant": a.body.tenant,
  });
  assert.equal(ok.res.status, 200);
});

test("owner-strict: token de sessão por PIN → 200 com Access configurado", async () => {
  const { req } = setup(ACCESS_ENV);
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "pin@strict.com", senha: "senha123", nome_empresa: "Pin Strict",
    }),
  });
  assert.equal(cad.res.status, 201);
  const setupPin = await req("/api/owner/setup", {
    method: "POST",
    body: JSON.stringify({ pin: "432100" }),
  }, {
    authorization: `Bearer ${cad.body.token}`,
    "x-facin-tenant": cad.body.tenant,
  });
  assert.equal(setupPin.res.status, 200, JSON.stringify(setupPin.body));

  const pinLogin = await req("/api/owner/login", {
    method: "POST",
    body: JSON.stringify({ pin: "432100" }),
  }, { "x-facin-tenant": cad.body.tenant });
  assert.equal(pinLogin.res.status, 200, JSON.stringify(pinLogin.body));
  assert.ok(pinLogin.body.token);

  const lista = await req("/api/owner/solicitacoes", undefined, {
    authorization: `Bearer ${pinLogin.body.token}`,
  });
  assert.equal(lista.res.status, 200, JSON.stringify(lista.body));
});

test("owner-strict: settings usa tenants.nome quando configuracoes.nome está vazio", async () => {
  const { req } = setup(ACCESS_ENV);
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "nome@strict.com", senha: "senha123", nome_empresa: "Nome da Firma",
    }),
  });
  assert.equal(cad.res.status, 201);

  // Força configuracoes.nome vazio mantendo tenants.nome.
  const wipe = await req("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ nome: "" }),
  }, { authorization: `Bearer ${cad.body.token}` });
  assert.equal(wipe.res.status, 200);

  const get = await req("/api/settings", undefined, {
    authorization: `Bearer ${cad.body.token}`,
  });
  assert.equal(get.res.status, 200);
  assert.equal(get.body.nome, "Nome da Firma");

  const save = await req("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ nome: "Nome da Firma LTDA" }),
  }, { authorization: `Bearer ${cad.body.token}` });
  assert.equal(save.res.status, 200);

  const again = await req("/api/settings", undefined, {
    authorization: `Bearer ${cad.body.token}`,
  });
  assert.equal(again.body.nome, "Nome da Firma LTDA");
});
