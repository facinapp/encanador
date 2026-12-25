import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono } from "./test-helpers.ts";
import { calcularTotalItens, totalComAbatimento } from "./lib/orcamentos.ts";

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nextWorkday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
  return isoOf(d);
}

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...envExtra };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, { ...init, headers: { "content-type": "application/json", ...(await comoDono(sqlite, path, headers ?? {})) } }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { app, env, req };
}

const SOLICITACAO = (over: Record<string, unknown> = {}) => JSON.stringify({
  nome: "Teste Cliente", telefone: "(81) 99999-8888",
  tipo_servico_id: 1, endereco: "Rua das Flores, 100 — Boa Viagem",
  descricao_problema: "Vazamento embaixo da pia da cozinha",
  ...over,
});

test("API: seed do piloto carrega tipos de serviço, prestadores e clientes", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/public/tipos-servico");
  assert.equal(res.status, 200);
  assert.equal(body.tipos.length, 8);
  const vazamento = body.tipos.find((t: any) => t.nome === "Vazamento");
  assert.equal(vazamento.area, "hidraulica");
  assert.equal(vazamento.pede_visita_tecnica, 1);
  const quadro = body.tipos.find((t: any) => t.nome === "Quadro elétrico");
  assert.equal(quadro.area, "eletrica");
  const prest = await req("/api/public/prestadores");
  assert.equal(prest.body.prestadores.length, 3);
  assert.ok(prest.body.prestadores.some((p: any) => p.name === "Marcos Oliveira"));
  const loja = await req("/api/public/loja");
  assert.equal(loja.body.taxa_visita, 80);
  assert.equal(loja.body.pix.configurado, false);
});

test("API: solicitação pública cria SOL-N com status solicitada", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  assert.equal(res.status, 201);
  // Número sequencial + sufixo aleatório: o código do vizinho não é adivinhável.
  assert.match(body.identifier, /^SOL-1-[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.equal(body.solicitacao.status, "solicitada");
  // Rota pública: o endereço do cliente nunca volta na resposta.
  assert.equal(body.solicitacao.endereco, undefined);
  // Acompanhar exige o número E o telefone; não há lista só pelo telefone.
  const minha = await req(`/api/public/solicitacoes/${body.identifier}?telefone=(81) 99999-8888`);
  assert.equal(minha.res.status, 200);
  assert.equal(minha.body.solicitacao.identifier, body.identifier);
  const lista = await req("/api/public/minhas-solicitacoes?telefone=(81) 99999-8888");
  assert.equal(lista.res.status, 404);
});

test("API: solicitação rejeita telefone sem DDD, endereço curto e tipo inválido", async () => {
  const { req } = setup();
  const noDdd = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO({ telefone: "99999-8888" }) });
  assert.equal(noDdd.res.status, 400);
  const noEnd = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO({ endereco: "Rua" }) });
  assert.equal(noEnd.res.status, 400);
  const noTipo = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO({ tipo_servico_id: 99 }) });
  assert.equal(noTipo.res.status, 400);
  const noDesc = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO({ descricao_problema: "ok" }) });
  assert.equal(noDesc.res.status, 400);
});

test("API: filtro por tenant_id isola os dados", async () => {
  const { req } = setup();
  const created = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  assert.equal(created.res.status, 201);
  const mine = await req("/api/owner/solicitacoes");
  assert.equal(mine.body.solicitacoes.length, 1);
  const other = await req("/api/owner/solicitacoes", undefined, { "x-facin-tenant": "outra-empresa" });
  assert.equal(other.body.solicitacoes.length, 0);
  const tipo = await req("/api/owner/tipos-servico", {
    method: "POST",
    body: JSON.stringify({ nome: "Serviço da outra", area: "hidraulica" }),
  }, { "x-facin-tenant": "outra-empresa" });
  assert.equal(tipo.res.status, 201);
  const mineTipos = await req("/api/public/tipos-servico");
  assert.ok(!mineTipos.body.tipos.some((t: any) => t.nome === "Serviço da outra"));
});

test("API: fluxo solicitada → orçamento → aprovada → visita → concluída", async () => {
  const { req } = setup();
  const created = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  const id = created.body.solicitacao.id as number;
  const skip = await req(`/api/owner/solicitacoes/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluida", forma_pagamento: "pix" }),
  });
  assert.equal(skip.res.status, 400);

  // Visita técnica cobra taxa.
  const date = nextWorkday();
  const visita = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id, prestador_id: 1, tipo: "tecnica", data: date, hora: "09:00",
    }),
  });
  assert.equal(visita.res.status, 201);
  const aposVisita = await req(`/api/owner/solicitacoes/${id}`);
  assert.equal(aposVisita.body.taxa_visita_cobrada, 80);

  // Orçamento com abatimento da taxa.
  const orc = await req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id,
      itens: [
        { descricao: "Mão de obra", quantidade: 1, valor_unitario: 200, tipo: "mao_de_obra" },
        { descricao: "Conexão", quantidade: 2, valor_unitario: 25, tipo: "material" },
      ],
    }),
  });
  assert.equal(orc.res.status, 201);
  assert.equal(orc.body.orcamento.taxa_visita_abatimento, 80);
  assert.equal(orc.body.orcamento.total, 170); // 250 - 80

  const env = await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/enviar`, { method: "POST" });
  assert.equal(env.res.status, 200);
  assert.ok(env.body.whatsapp_link.startsWith("https://wa.me/55"));
  const aposEnvio = await req(`/api/owner/solicitacoes/${id}`);
  assert.equal(aposEnvio.body.status, "orcamento_enviado");

  const aprova = await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado" }),
  });
  assert.equal(aprova.res.status, 200);
  const aposAprova = await req(`/api/owner/solicitacoes/${id}`);
  assert.equal(aposAprova.body.status, "aprovada");
  assert.equal(aposAprova.body.total, 170);
  assert.equal(aposAprova.body.taxa_visita_abatida, 80);

  const exec = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id, prestador_id: 1, tipo: "execucao", data: date, hora: "14:00",
    }),
  });
  assert.equal(exec.res.status, 201);
  const aposExec = await req(`/api/owner/solicitacoes/${id}`);
  assert.equal(aposExec.body.status, "visita_agendada");

  const noPay = await req(`/api/owner/solicitacoes/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluida" }),
  });
  assert.equal(noPay.res.status, 400);
  const done = await req(`/api/owner/solicitacoes/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluida", forma_pagamento: "pix" }),
  });
  assert.equal(done.res.status, 200);
  assert.equal(done.body.solicitacao.status, "concluida");
  assert.equal(done.body.solicitacao.forma_pagamento, "pix");
  const back = await req(`/api/owner/solicitacoes/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "aprovada" }),
  });
  assert.equal(back.res.status, 400);
});

test("API: recusa de orçamento registra status recusada", async () => {
  const { req } = setup();
  const created = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  const id = created.body.solicitacao.id as number;
  const orc = await req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id,
      itens: [{ descricao: "Serviço", quantidade: 1, valor_unitario: 100, tipo: "mao_de_obra" }],
    }),
  });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/enviar`, { method: "POST" });
  const recusa = await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "recusado" }),
  });
  assert.equal(recusa.res.status, 200);
  const det = await req(`/api/owner/solicitacoes/${id}`);
  assert.equal(det.body.status, "recusada");
});

test("API: agenda de visita por técnico sem conflito de horário", async () => {
  const { req } = setup();
  const a = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  const b = await req("/api/public/solicitacoes", {
    method: "POST",
    body: SOLICITACAO({ nome: "Outro", telefone: "(81) 98888-7777", descricao_problema: "Tomada sem energia no quarto" }),
  });
  const date = nextWorkday();
  const v1 = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: a.body.solicitacao.id, prestador_id: 1, tipo: "tecnica", data: date, hora: "10:00",
    }),
  });
  assert.equal(v1.res.status, 201);
  const conflito = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: b.body.solicitacao.id, prestador_id: 1, tipo: "tecnica", data: date, hora: "10:00",
    }),
  });
  assert.equal(conflito.res.status, 400);
  assert.ok(String(conflito.body.error).includes("já tem visita"));
  const okOutro = await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: b.body.solicitacao.id, prestador_id: 2, tipo: "tecnica", data: date, hora: "10:00",
    }),
  });
  assert.equal(okOutro.res.status, 201);
});

test("API: orçamento calcula total e abatimento da taxa de visita", async () => {
  assert.equal(calcularTotalItens([
    { descricao: "a", quantidade: 2, valor_unitario: 50, tipo: "material" },
    { descricao: "b", quantidade: 1, valor_unitario: 120, tipo: "mao_de_obra" },
  ]), 220);
  assert.equal(totalComAbatimento(220, 80), 140);
  assert.equal(totalComAbatimento(50, 80), 0);
});

test("API: caixa do dia soma serviços, taxas e sinais", async () => {
  const { req } = setup();
  const date = nextWorkday();
  const created = await req("/api/public/solicitacoes", { method: "POST", body: SOLICITACAO() });
  const id = created.body.solicitacao.id as number;
  await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id, prestador_id: 1, tipo: "tecnica", data: date, hora: "09:00",
    }),
  });
  const orc = await req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id,
      itens: [{ descricao: "Serviço", quantidade: 1, valor_unitario: 200, tipo: "mao_de_obra" }],
    }),
  });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/enviar`, { method: "POST" });
  await req(`/api/owner/orcamentos/${orc.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado" }),
  });
  await req("/api/owner/visitas", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: id, prestador_id: 1, tipo: "execucao", data: date, hora: "15:00",
    }),
  });
  await req(`/api/owner/solicitacoes/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluida", forma_pagamento: "pix" }),
  });
  const caixa = await req(`/api/owner/caixa?data=${date}`);
  // taxa 80 + serviço 120 (200-80) = 200
  assert.equal(caixa.body.taxas_visita, 80);
  assert.equal(caixa.body.servicos, 1);
  assert.ok(caixa.body.total >= 200);
  assert.equal(caixa.body.por_forma.pix, caixa.body.total);
});

test("API: privacidade e health respondem", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/health");
  assert.equal(res.status, 200);
  assert.equal(body.app, "facin-encanador");
  const priv = await req("/privacidade");
  assert.equal(priv.res.status, 200);
});

test("guarda: variáveis antigas do Access não abrem nada; sem token é 401", async () => {
  const { req } = setup({
    CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
    CF_ACCESS_AUD: "PREENCHER_APOS_ACCESS",
  });
  const resumo = await req("/api/owner/resumo", undefined, { authorization: "" });
  assert.equal(resumo.res.status, 401);
  const pub = await req("/api/public/tipos-servico");
  assert.equal(pub.res.status, 200);
});

test("guarda: /api/owner/* sem token é 401; rotas públicas seguem 200", async () => {
  const { req } = setup({
    CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
    CF_ACCESS_AUD: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
  });
  const resumo = await req("/api/owner/resumo", undefined, { authorization: "" });
  assert.equal(resumo.res.status, 401);
  const caixa = await req("/api/owner/caixa", undefined, { authorization: "" });
  assert.equal(caixa.res.status, 401);
  const pub = await req("/api/public/tipos-servico");
  assert.equal(pub.res.status, 200);
  assert.equal(pub.body.tipos.length, 8);
  const health = await req("/api/health");
  assert.equal(health.res.status, 200);
});

test("guarda: sem PIN não existe modo aberto; com o token do dono, 200", async () => {
  const { req } = setup();
  const aberto = await req("/api/owner/resumo", undefined, { authorization: "" });
  assert.equal(aberto.res.status, 401);
  const resumo = await req("/api/owner/resumo");
  assert.equal(resumo.res.status, 200);
  const clientes = await req("/api/owner/clientes");
  assert.equal(clientes.res.status, 200);
});
