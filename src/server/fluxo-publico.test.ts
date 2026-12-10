/**
 * Correções 4 e 6: fluxo público isolado por tenant + ver/cancelar pedido.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";

function setup() {
  const { db } = makeTestDb();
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
  return { req };
}

test("fluxo público: slug lista só itens do tenant e confirmação valida o tipo nele", async () => {
  const { req } = setup();
  const a = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "a@fluxo.com", senha: "senha123", nome_empresa: "Fluxo Alfa",
    }),
  });
  const b = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "b@fluxo.com", senha: "senha123", nome_empresa: "Fluxo Beta",
    }),
  });
  assert.equal(a.res.status, 201);
  assert.equal(b.res.status, 201);

  const lojaA = await req(`/api/public/loja?tenant=${a.body.tenant}`);
  assert.equal(lojaA.body.nome, "Fluxo Alfa");
  assert.equal(lojaA.body.tenant, a.body.tenant);

  const tiposA = await req(`/api/public/tipos-servico?tenant=${a.body.tenant}`);
  const tiposB = await req(`/api/public/tipos-servico?tenant=${b.body.tenant}`);
  assert.equal(tiposA.body.tipos.length, 8);
  assert.equal(tiposB.body.tipos.length, 8);
  const idsA = new Set(tiposA.body.tipos.map((t: any) => t.id));
  const idsB = new Set(tiposB.body.tipos.map((t: any) => t.id));
  for (const id of idsA) assert.equal(idsB.has(id), false);

  const tipoB = tiposB.body.tipos[0];
  const leak = await req(`/api/public/solicitacoes?tenant=${a.body.tenant}`, {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 97777-6666",
      tipo_servico_id: tipoB.id, endereco: "Rua X, 1 - Centro",
      descricao_problema: "Tentativa com tipo de outro tenant",
    }),
  });
  assert.equal(leak.res.status, 400);

  const tipoA = tiposA.body.tipos.find((t: any) => t.nome === "Vazamento");
  const ok = await req(`/api/public/solicitacoes?tenant=${a.body.tenant}`, {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente Alfa", telefone: "(81) 96666-5555",
      tipo_servico_id: tipoA.id, endereco: "Rua Alfa, 2 - Centro",
      descricao_problema: "Vazamento sob a pia da cozinha",
    }),
  });
  assert.equal(ok.res.status, 201);
  assert.equal(ok.body.identifier, "SOL-1");
});

test("fluxo público: cliente vê e cancela a própria solicitação do tenant", async () => {
  const { req } = setup();
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: "cancela@fluxo.com", senha: "senha123", nome_empresa: "Cancela Já",
    }),
  });
  const tenant = cad.body.tenant as string;
  const tipos = await req(`/api/public/tipos-servico?tenant=${tenant}`);
  const tipoId = tipos.body.tipos[0].id as number;
  const created = await req(`/api/public/solicitacoes?tenant=${tenant}`, {
    method: "POST",
    body: JSON.stringify({
      nome: "Maria", telefone: "(81) 95555-4444",
      tipo_servico_id: tipoId, endereco: "Rua Cancelar, 9 - Boa Vista",
      descricao_problema: "Torneira pingando sem parar",
    }),
  });
  assert.equal(created.res.status, 201);
  const identifier = created.body.identifier as string;

  const minhas = await req(
    `/api/public/minhas-solicitacoes?telefone=81955554444&tenant=${tenant}`,
  );
  assert.equal(minhas.body.solicitacoes.length, 1);

  const view = await req(
    `/api/public/solicitacoes/${identifier}?telefone=81955554444&tenant=${tenant}`,
  );
  assert.equal(view.res.status, 200);
  assert.equal(view.body.solicitacao.status, "solicitada");

  const wrongPhone = await req(`/api/public/solicitacoes/${identifier}/cancelar?tenant=${tenant}`, {
    method: "POST",
    body: JSON.stringify({ telefone: "81911112222" }),
  });
  assert.equal(wrongPhone.res.status, 404);

  const otherTenant = await req(`/api/public/solicitacoes/${identifier}/cancelar?tenant=default`, {
    method: "POST",
    body: JSON.stringify({ telefone: "81955554444" }),
  });
  assert.equal(otherTenant.res.status, 404);

  const cancel = await req(`/api/public/solicitacoes/${identifier}/cancelar?tenant=${tenant}`, {
    method: "POST",
    body: JSON.stringify({ telefone: "81955554444" }),
  });
  assert.equal(cancel.res.status, 200, JSON.stringify(cancel.body));
  assert.equal(cancel.body.solicitacao.status, "cancelada");
});
