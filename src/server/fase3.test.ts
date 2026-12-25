import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono } from "./test-helpers.ts";

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nextWorkday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
  return isoOf(d);
}

function setup() {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, { ...init, headers: { "content-type": "application/json", ...(await comoDono(sqlite, path, headers ?? {})) } }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req };
}

async function loginAs(req: Awaited<ReturnType<typeof setup>>["req"], email: string, senha: string, nomeEmpresa: string) {
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email, senha, nome_empresa: nomeEmpresa }),
  });
  assert.equal(cad.res.status, 201, JSON.stringify(cad.body));
  return { token: cad.body.token as string, tenant: cad.body.tenant as string };
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

test("fase3: cadastro cria tenant com seed próprio e slug único; login por e-mail e senha", async () => {
  const { req } = setup();
  const { token, tenant } = await loginAs(req, "dona@hidraulicanorte.com", "senha123", "Hidráulica Norte");
  assert.equal(tenant, "hidraulica-norte");
  const tipos = await req(`/api/public/tipos-servico?tenant=${tenant}`, undefined, auth(token));
  assert.equal(tipos.body.tipos.length, 8);
  const piloto = await req("/api/public/tipos-servico");
  assert.equal(piloto.body.tipos.length, 8);
  const dupe = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "dona@hidraulicanorte.com", senha: "outra123", nome_empresa: "Outro" }),
  });
  assert.equal(dupe.res.status, 409);
  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@hidraulicanorte.com", senha: "senha123" }),
  });
  assert.equal(login.res.status, 200);
  assert.equal(login.body.tenant, "hidraulica-norte");
  const wrong = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@hidraulicanorte.com", senha: "errada" }),
  });
  assert.equal(wrong.res.status, 401);
});

test("fase3: trocar o slug move o tenant sem perder os dados", async () => {
  const { req } = setup();
  const { token, tenant } = await loginAs(req, "dona@hidraulicanorte.com", "senha123", "Hidráulica Norte");
  const tiposTenant = await req(`/api/public/tipos-servico?tenant=${tenant}`);
  const tipoId = (tiposTenant.body.tipos.find((t: any) => t.nome === "Vazamento") as any).id as number;
  const booked = await req("/api/public/solicitacoes?tenant=hidraulica-norte", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 99999-1111", tipo_servico_id: tipoId,
      endereco: "Rua A, 10 — Centro", descricao_problema: "Cano estourado no banheiro",
    }),
  }, auth(token));
  assert.equal(booked.res.status, 201);
  const slug = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "hidro-norte" }),
  }, { ...auth(token), "x-facin-tenant": tenant });
  assert.equal(slug.res.status, 200);
  assert.equal(slug.body.tenant, "hidro-norte");
  const minha = await req(`/api/public/solicitacoes/${booked.body.identifier}?telefone=(81) 99999-1111&tenant=hidro-norte`);
  assert.equal(minha.res.status, 200, JSON.stringify(minha.body));
  assert.equal(minha.body.solicitacao.identifier, booked.body.identifier);
  const stale = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "default" }),
  }, { ...auth(token), "x-facin-tenant": "hidro-norte" });
  assert.equal(stale.res.status, 401);
  const relogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@hidraulicanorte.com", senha: "senha123" }),
  });
  assert.equal(relogin.res.status, 200);
  assert.equal(relogin.body.tenant, "hidro-norte");
  const bad = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "default" }),
  }, { ...auth(relogin.body.token as string), "x-facin-tenant": "hidro-norte" });
  assert.equal(bad.res.status, 400);
});

test("fase3: sinal fixo sem Pix configurado fica isento; com visita, a fila é gerada", async () => {
  const { req } = setup();
  await req("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ sinal_tipo: "fixo", sinal_valor: 50 }),
  });
  const date = nextWorkday();
  const booked = await req("/api/public/solicitacoes", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente Sinal", telefone: "(81) 99999-4444", tipo_servico_id: 1,
      endereco: "Rua B, 20 — Casa Forte", descricao_problema: "Vazamento no banheiro social",
    }),
  });
  assert.equal(booked.res.status, 201);
  const id = booked.body.solicitacao.id as number;
  const orc = await req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id,
      itens: [{ descricao: "Serviço", quantidade: 1, valor_unitario: 200, tipo: "mao_de_obra" }],
    }),
  });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/enviar`, { method: "POST" });
  const aprova = await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado", pedir_sinal: true }),
  });
  assert.equal(aprova.res.status, 200);
  assert.equal(aprova.body.sinal_valor, 50);
  assert.equal(aprova.body.sinal_status, "isento");
  assert.equal(aprova.body.pix_payload, "");

  const visita = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id, prestador_id: 1, tipo: "execucao", data: date, hora: "10:00",
    }),
  });
  assert.equal(visita.res.status, 201);
  // 1 confirmação + 2 lembretes (janelas padrão 1440 e 120 min).
  const fila = await req("/api/lembretes");
  assert.equal(fila.body.fila.length, 3);
  assert.equal(fila.body.fila.filter((f: any) => f.tipo === "confirmacao").length, 1);
  assert.equal(fila.body.fila.filter((f: any) => f.tipo === "lembrete").length, 2);
  assert.ok(fila.body.fila[0].whatsapp_link.startsWith("https://wa.me/55"));
  const gerar = await req("/api/lembretes/gerar", {
    method: "POST",
    body: JSON.stringify({ visita_id: visita.body.id }),
  });
  assert.equal(gerar.body.total, 3);
  const fila2 = await req("/api/lembretes");
  assert.equal(fila2.body.fila.length, 3);
  const conf = fila.body.fila.find((f: any) => f.tipo === "confirmacao");
  const enviado = await req(`/api/lembretes/${conf.id}/enviado`, { method: "POST" });
  assert.equal(enviado.res.status, 200);
});

test("fase3: opt-out de WhatsApp não gera fila; retorno lista quem sumiu", async () => {
  const { req } = setup();
  const booked = await req("/api/public/solicitacoes", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente Sumido", telefone: "(81) 99999-5555", tipo_servico_id: 1,
      endereco: "Rua C, 30 — Espinheiro", descricao_problema: "Torneira pingando sem parar",
    }),
  });
  const solicitacaoId = booked.body.solicitacao.id as number;
  // A resposta pública não traz dados do cliente; o dono vê no painel.
  const clienteId = (await req(`/api/owner/solicitacoes/${solicitacaoId}`)).body.cliente_id as number;
  await req(`/api/owner/clientes/${clienteId}/opt-out`, {
    method: "POST", body: JSON.stringify({ nao_receber_whatsapp: true }),
  });
  const date = nextWorkday();
  // Aprovar e agendar visita para gerar fila.
  const orc = await req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: solicitacaoId,
      itens: [{ descricao: "Serviço", quantidade: 1, valor_unitario: 100, tipo: "mao_de_obra" }],
    }),
  });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/enviar`, { method: "POST" });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado" }),
  });
  const visita = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: solicitacaoId, prestador_id: 1, tipo: "execucao", data: date, hora: "11:00",
    }),
  });
  const gerar = await req("/api/lembretes/gerar", {
    method: "POST", body: JSON.stringify({ visita_id: visita.body.id }),
  });
  assert.equal(gerar.body.total, 0);
  await req(`/api/owner/solicitacoes/${solicitacaoId}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluida", forma_pagamento: "pix" }),
  });
  const retorno = await req("/api/retencao/retorno");
  assert.equal(retorno.body.lista.length, 0);
  await req(`/api/owner/clientes/${clienteId}/opt-out`, {
    method: "POST", body: JSON.stringify({ nao_receber_whatsapp: false }),
  });
  const retorno2 = await req("/api/retencao/retorno");
  // Concluído hoje: ainda não entrou na lista de retorno.
  assert.equal(retorno2.body.lista.length, 0);
});

test("fase3: vitrine /p/<slug> é pública e isolada por tenant", async () => {
  const { req } = setup();
  const { tenant } = await loginAs(req, "dona@hidraulicanorte.com", "senha123", "Hidráulica Norte");
  const loja = await req(`/api/public/loja?tenant=${tenant}`);
  assert.equal(loja.res.status, 200);
  assert.equal(loja.body.tenant, tenant);
  const tipos = await req(`/api/public/tipos-servico?tenant=${tenant}`);
  assert.equal(tipos.body.tipos.length, 8);
  const authCfg = await req("/api/public/auth-config");
  assert.equal(authCfg.body.google, true);
  assert.equal(authCfg.body.pin, true);
});
