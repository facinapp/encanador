import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { definirRelogio, mesSaoPaulo, registrarUso } from "./lib/plano.ts";
import { PLANO_CONFIG } from "./lib/plano-config.ts";

const TOKEN_SUPORTE = "suporte-facin-teste-1234567890";
const TETO = PLANO_CONFIG.gratis.tetoMensal;

function setup() {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, FACIN_SUPORTE_TOKEN: TOKEN_SUPORTE };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, { ...init, headers: { "content-type": "application/json", ...(headers ?? {}) } }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req, sqlite };
}

type Req = ReturnType<typeof setup>["req"];

async function conta(req: Req, email: string, nomeEmpresa: string) {
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email, senha: "senha123", nome_empresa: nomeEmpresa }),
  });
  assert.equal(cad.res.status, 201, JSON.stringify(cad.body));
  const tenant = cad.body.tenant as string;
  const h = { authorization: `Bearer ${cad.body.token as string}`, "x-facin-tenant": tenant };
  return { tenant, h };
}

let telSeq = 0;

async function novaSolicitacao(req: Req, c: { tenant: string; h: Record<string, string> }): Promise<number> {
  const tipos = await req(`/api/public/tipos-servico?tenant=${c.tenant}`);
  const tipoId = tipos.body.tipos[0].id as number;
  telSeq++;
  const r = await req(`/api/public/solicitacoes?tenant=${c.tenant}`, {
    method: "POST",
    body: JSON.stringify({
      nome: `Cliente ${telSeq}`,
      telefone: `(81) 9${String(80000000 + telSeq).padStart(8, "0")}`,
      tipo_servico_id: tipoId,
      endereco: "Rua A, 10, Centro",
      descricao_problema: "Torneira pingando na cozinha",
    }),
  }, { ...c.h, "cf-connecting-ip": `192.0.2.${telSeq % 250}` }); // um cliente por IP: o limite público é por IP
  assert.equal(r.res.status, 201, JSON.stringify(r.body));
  return r.body.solicitacao.id as number;
}

async function criarOrcamento(req: Req, c: { tenant: string; h: Record<string, string> }) {
  const sol = await novaSolicitacao(req, c);
  return req("/api/owner/orcamentos", {
    method: "POST",
    body: JSON.stringify({
      solicitacao_id: sol,
      itens: [{ descricao: "Troca de reparo", quantidade: 1, valor_unitario: 120, tipo: "mao_de_obra" }],
    }),
  }, c.h);
}

async function enviar(req: Req, c: { h: Record<string, string> }, id: number) {
  const r = await req(`/api/owner/orcamentos/${id}/enviar`, { method: "POST" }, c.h);
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
}

async function enviarVarios(req: Req, c: { tenant: string; h: Record<string, string> }, n: number) {
  for (let i = 0; i < n; i++) {
    const o = await criarOrcamento(req, c);
    assert.equal(o.res.status, 201, JSON.stringify(o.body));
    await enviar(req, c, o.body.orcamento.id as number);
  }
}

async function plano(req: Req, c: { h: Record<string, string> }) {
  const r = await req("/api/owner/plano", undefined, c.h);
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  return r.body;
}

function fixarRelogio(iso: string) {
  let t = new Date(iso).getTime();
  definirRelogio(() => new Date(t));
  return { avancarHoras: (h: number) => { t += h * 3_600_000; } };
}

test.afterEach(() => definirRelogio(null));

test("plano: mês calculado no fuso de São Paulo", () => {
  assert.equal(mesSaoPaulo(new Date("2026-04-01T02:30:00Z")), "2026-03");
  assert.equal(mesSaoPaulo(new Date("2026-04-01T03:30:00Z")), "2026-04");
});

test("plano: contador sobe na criação e uma vez por orçamento", async () => {
  fixarRelogio("2026-05-10T15:00:00Z");
  const { req } = setup();
  const c = await conta(req, "a@hidro.com", "Hidro A");
  assert.equal((await plano(req, c)).usados, 0);

  const o = await criarOrcamento(req, c);
  assert.equal(o.res.status, 201);
  assert.equal((await plano(req, c)).usados, 1, "criar o orçamento conta 1");

  const id = o.body.orcamento.id as number;
  await enviar(req, c, id);
  await enviar(req, c, id);
  const resp = await req(`/api/owner/orcamentos/${id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado" }),
  }, c.h);
  assert.equal(resp.res.status, 200, JSON.stringify(resp.body));
  assert.equal((await plano(req, c)).usados, 1, "enviar, reenviar e responder o mesmo orçamento não conta de novo");

  const o2 = await criarOrcamento(req, c);
  assert.equal(o2.res.status, 201);
  const p = await plano(req, c);
  assert.equal(p.usados, 2, "segundo orçamento conta 2");
  assert.equal(p.teto, TETO);
  assert.equal(p.fase, "livre");
  assert.equal(p.plano, "gratis");
});

test("plano: registrar o mesmo orçamento de novo não conta", async () => {
  fixarRelogio("2026-05-10T15:00:00Z");
  const { req } = setup();
  const c = await conta(req, "a2@hidro.com", "Hidro A2");
  const o = await criarOrcamento(req, c);
  const id = o.body.orcamento.id as number;
  assert.deepEqual(await registrarUso(c.tenant, id), { contou: false });
  assert.equal((await plano(req, c)).usados, 1);
});

test("plano: virada do mês zera a contagem", async () => {
  const relogio = fixarRelogio("2026-03-31T23:00:00-03:00");
  const { req } = setup();
  const c = await conta(req, "b@hidro.com", "Hidro B");
  await enviarVarios(req, c, 3);
  let p = await plano(req, c);
  assert.equal(p.mes, "2026-03");
  assert.equal(p.usados, 3);

  relogio.avancarHoras(2);
  p = await plano(req, c);
  assert.equal(p.mes, "2026-04");
  assert.equal(p.usados, 0);
  assert.equal(p.fase, "livre");
  assert.equal((await criarOrcamento(req, c)).res.status, 201);
  assert.equal((await plano(req, c)).usados, 1, "orçamento do mês novo conta no mês novo");
});

test("plano: atingir o teto abre carência sem bloquear; aviso aos 80%", async () => {
  fixarRelogio("2026-06-05T12:00:00Z");
  const { req } = setup();
  const c = await conta(req, "c@hidro.com", "Hidro C");

  await enviarVarios(req, c, Math.ceil(TETO * PLANO_CONFIG.avisoEmFracao));
  assert.equal((await plano(req, c)).fase, "aviso");

  await enviarVarios(req, c, TETO - Math.ceil(TETO * PLANO_CONFIG.avisoEmFracao));
  const p = await plano(req, c);
  assert.equal(p.usados, TETO);
  assert.equal(p.fase, "carencia");
  assert.equal(p.carencia_ate, new Date(Date.parse("2026-06-05T12:00:00Z") + 72 * 3_600_000).toISOString());

  const extra = await criarOrcamento(req, c);
  assert.equal(extra.res.status, 201, "durante a carência ainda cria orçamento novo");
  await enviar(req, c, extra.body.orcamento.id as number);
  assert.equal((await plano(req, c)).usados, TETO + 1);
});

test("plano: fim da carência bloqueia só orçamento novo; o resto segue", async () => {
  const relogio = fixarRelogio("2026-06-05T12:00:00Z");
  const { req } = setup();
  const c = await conta(req, "d@hidro.com", "Hidro D");
  await enviarVarios(req, c, TETO);

  const rascunho = await criarOrcamento(req, c);
  assert.equal(rascunho.res.status, 201);

  relogio.avancarHoras(71);
  assert.equal((await plano(req, c)).fase, "carencia");
  relogio.avancarHoras(2);
  assert.equal((await plano(req, c)).fase, "bloqueado");

  const bloqueado = await criarOrcamento(req, c);
  assert.equal(bloqueado.res.status, 402);
  assert.match(bloqueado.body.error as string, /próximo mês/);
  assert.equal(bloqueado.body.plano.fase, "bloqueado");

  await enviar(req, c, rascunho.body.orcamento.id as number);
  const resp = await req(`/api/owner/orcamentos/${rascunho.body.orcamento.id}/responder`, {
    method: "POST", body: JSON.stringify({ resposta: "aprovado" }),
  }, c.h);
  assert.equal(resp.res.status, 200, JSON.stringify(resp.body));

  await novaSolicitacao(req, c);
  for (const path of ["/api/owner/solicitacoes", "/api/owner/orcamentos", "/api/owner/caixa", "/api/owner/visitas"]) {
    const r = await req(path, undefined, c.h);
    assert.equal(r.res.status, 200, `${path} não pode travar`);
  }
});

test("plano: pago nunca bloqueia e tira a marca; ativação só com token do suporte", async () => {
  fixarRelogio("2026-07-02T12:00:00Z");
  const { req, sqlite } = setup();
  const c = await conta(req, "e@hidro.com", "Hidro E");

  const loja1 = await req(`/api/public/loja?tenant=${c.tenant}`);
  assert.equal(loja1.body.marca_facin, true, "grátis mostra a marca");
  assert.equal(loja1.body.marca_atribuicao, "Orçamento pedido pelo facin.app");

  const semToken = await req("/api/suporte/plano", { method: "POST", body: JSON.stringify({ tenant: c.tenant, plano: "pago" }) });
  assert.equal(semToken.res.status, 401);
  const doDono = await req("/api/suporte/plano", { method: "POST", body: JSON.stringify({ tenant: c.tenant, plano: "pago" }) }, c.h);
  assert.equal(doDono.res.status, 401, "o dono não ativa o próprio plano");
  const inexistente = await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: "nao-existe", plano: "pago" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  assert.equal(inexistente.res.status, 404);

  const ativa = await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: c.tenant, plano: "pago", observacao: "Pix manual conferido" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  assert.equal(ativa.res.status, 200, JSON.stringify(ativa.body));
  const row = sqlite.prepare("SELECT plano, origem, ativado_em FROM tenant_plano WHERE tenant_id = ?").get(c.tenant) as any;
  assert.equal(row.plano, "pago");
  assert.equal(row.origem, "manual");
  assert.equal(row.ativado_em, "2026-07-02T12:00:00.000Z");

  const loja2 = await req(`/api/public/loja?tenant=${c.tenant}`);
  assert.equal(loja2.body.marca_facin, false, "pago remove a marca");

  await enviarVarios(req, c, TETO + 3);
  const p = await plano(req, c);
  assert.equal(p.plano, "pago");
  assert.equal(p.fase, "ilimitado");
  assert.equal(p.teto, null);
  assert.equal(p.usados, TETO + 3);
  const mais = await criarOrcamento(req, c);
  assert.equal(mais.res.status, 201);
});

test("plano: mês avulso vencido volta ao grátis e a marca reaparece", async () => {
  const relogio = fixarRelogio("2026-07-02T12:00:00Z");
  const { req } = setup();
  const c = await conta(req, "f@hidro.com", "Hidro F");
  const ativa = await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: c.tenant, plano: "pago", valido_ate: "2026-07-20T00:00:00Z" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  assert.equal(ativa.res.status, 200);
  assert.equal((await req(`/api/public/loja?tenant=${c.tenant}`)).body.marca_facin, false);
  relogio.avancarHoras(24 * 20);
  assert.equal((await req(`/api/public/loja?tenant=${c.tenant}`)).body.marca_facin, true);
  assert.equal((await plano(req, c)).plano, "gratis");
});

test("plano: tenant A não vê nem afeta o uso do tenant B", async () => {
  const relogio = fixarRelogio("2026-08-03T12:00:00Z");
  const { req } = setup();
  const a = await conta(req, "a@norte.com", "Norte A");
  const b = await conta(req, "b@sul.com", "Sul B");

  await enviarVarios(req, a, TETO);
  relogio.avancarHoras(73);
  assert.equal((await plano(req, a)).fase, "bloqueado");

  const pb = await plano(req, b);
  assert.equal(pb.usados, 0);
  assert.equal(pb.fase, "livre");
  const ob = await criarOrcamento(req, b);
  assert.equal(ob.res.status, 201);
  assert.equal((await plano(req, b)).usados, 1);
  assert.equal((await plano(req, a)).usados, TETO, "orçamento de B não conta para A");

  const espiar = await req("/api/owner/plano", undefined, { authorization: b.h.authorization, "x-facin-tenant": a.tenant });
  assert.equal(espiar.res.status, 401, "token de B não lê o uso de A");

  await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: b.tenant, plano: "pago" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  assert.equal((await plano(req, a)).fase, "bloqueado", "plano de B não libera A");
  assert.equal((await req(`/api/public/loja?tenant=${a.tenant}`)).body.marca_facin, true);
  assert.equal((await req(`/api/public/loja?tenant=${b.tenant}`)).body.marca_facin, false);
});

test("plano: trocar o slug mantém plano e uso; com plano pago, só pelo suporte", async () => {
  fixarRelogio("2026-09-01T15:00:00Z");
  const { req } = setup();
  const pago = await conta(req, "p@hidro.com", "Hidro P");
  await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: pago.tenant, plano: "pago" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  const negado = await req("/api/auth/slug", { method: "POST", body: JSON.stringify({ slug: "hidro-p-novo" }) }, pago.h);
  assert.equal(negado.res.status, 403);
  const c = await conta(req, "g@hidro.com", "Hidro G");
  await enviarVarios(req, c, 2);
  const slug = await req("/api/auth/slug", { method: "POST", body: JSON.stringify({ slug: "hidro-g-novo" }) }, c.h);
  assert.equal(slug.res.status, 200, JSON.stringify(slug.body));
  await req("/api/suporte/plano", {
    method: "POST", body: JSON.stringify({ tenant: "hidro-g-novo", plano: "pago" }),
  }, { "x-facin-suporte": TOKEN_SUPORTE });
  const login = await req("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "g@hidro.com", senha: "senha123" }) });
  assert.equal(login.res.status, 200);
  const p = await plano(req, { h: { authorization: `Bearer ${login.body.token}`, "x-facin-tenant": "hidro-g-novo" } });
  assert.equal(p.plano, "pago");
  assert.equal(p.usados, 2);
});
