import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";

// Proteções antes da venda no thelinkpays: um estranho que se cadastra nunca
// alcança os dados de outra empresa, e o endereço da casa do cliente nunca
// sai por uma rota pública. Aqui o pedido vai SEM o token automático dos
// outros testes: cada chamada leva só o que o teste passa.

function proximoDiaUtil(dias = 1): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Segredo do suporte nos testes: o primeiro PIN do piloto só sai com ele.
const SUPORTE = "suporte-segredo-de-teste-123";
const COM_SUPORTE = { "x-facin-suporte": SUPORTE };

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, FACIN_SUPORTE_TOKEN: SUPORTE, ...envExtra };
  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, env);
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> };
  };
  return { req, sqlite };
}

type Req = ReturnType<typeof setup>["req"];

let contas = 0;
async function criarEmpresa(req: Req, nome: string) {
  const n = ++contas;
  const r = await req("POST", "/api/auth/cadastro", {
    email: `dona${n}@encanador.com`, senha: "senha123", nome_empresa: nome,
  }, { "cf-connecting-ip": `198.51.100.${n % 250}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const tenant = r.body.tenant as string;
  return { tenant, email: `dona${n}@encanador.com`, auth: { authorization: `Bearer ${r.body.token}`, "x-facin-tenant": tenant } };
}

async function primeiros(req: Req, tenant: string) {
  const t = await req("GET", `/api/public/tipos-servico?tenant=${tenant}`);
  const p = await req("GET", `/api/public/prestadores?tenant=${tenant}`);
  return { tipo: t.body.tipos[0].id as number, prestador: p.body.prestadores[0].id as number };
}

async function pedir(req: Req, tenant: string, tipo: number, extra: Record<string, unknown> = {}) {
  return req("POST", `/api/public/solicitacoes?tenant=${tenant}`, {
    nome: "Cliente Teste", telefone: "(81) 99999-0000", tipo_servico_id: tipo,
    endereco: "Rua das Flores, 100 — Boa Viagem", descricao_problema: "Vazamento embaixo da pia",
    ...extra,
  });
}

function jwtSemAssinatura(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.`;
}

test("google: token forjado com o e-mail da dona não entra; sem GOOGLE_CLIENT_ID, 503", async (t) => {
  const original = globalThis.fetch;
  // O Google recusa o token forjado (tokeninfo responde 400).
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "invalid_token" }), { status: 400 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });

  const desligado = setup();
  const semId = await desligado.req("POST", "/api/auth/google", { id_token: jwtSemAssinatura({ sub: "x", email: "a@b.com" }) });
  assert.equal(semId.status, 503);

  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: "cliente.apps.googleusercontent.com" });
  const vitima = await criarEmpresa(req, "Hidráulica Vítima");
  const r = await req("POST", "/api/auth/google", {
    id_token: jwtSemAssinatura({ sub: "atacante", email: vitima.email, email_verified: true }),
  });
  assert.equal(r.status, 401);
  assert.equal(r.body.token, undefined);
  const conta = sqlite.prepare("SELECT google_sub FROM tenant_contas WHERE email = ?").get(vitima.email) as { google_sub: string };
  assert.equal(conta.google_sub, "", "o sub do atacante foi gravado na conta da vítima");
});

test("setup: PIN de outra empresa dá 404; empresa cadastrada sem token não ganha PIN", async () => {
  const { req, sqlite } = setup();
  const naoExiste = await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-tenant": "empresa-alheia", ...COM_SUPORTE });
  assert.equal(naoExiste.status, 404);
  const vitima = await criarEmpresa(req, "Encanador Alvo");
  const ataque = await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(ataque.status, 404);
  const comSuporte = await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-tenant": vitima.tenant, ...COM_SUPORTE });
  assert.equal(comSuporte.status, 401);
  const row = sqlite.prepare("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?").get(vitima.tenant) as { pin_hash: string };
  assert.equal(row.pin_hash, "", "o PIN da empresa foi criado sem login");
  const login = await req("POST", "/api/owner/login", { pin: "123456" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(login.status, 401);
  // Com o piloto já tendo dono, o `default` também não cria PIN sem token,
  // nem com o segredo do suporte.
  const piloto = await req("POST", "/api/owner/setup", { pin: "123456" }, COM_SUPORTE);
  assert.equal(piloto.status, 404);
  // Logada na conta, a dona cria o PIN dela (uma vez só).
  const daDona = await req("POST", "/api/owner/setup", { pin: "432100" }, vitima.auth);
  assert.equal(daDona.status, 200);
  const deNovo = await req("POST", "/api/owner/setup", { pin: "999999" }, vitima.auth);
  assert.equal(deNovo.status, 409);
});

test("guarda: sem token é 401 mesmo sem PIN; token de outra empresa também", async () => {
  const { req } = setup();
  const semNada = await req("GET", "/api/owner/resumo");
  assert.equal(semNada.status, 401);
  const a = await criarEmpresa(req, "Hidro A");
  const b = await criarEmpresa(req, "Hidro B");
  assert.equal((await req("GET", "/api/owner/clientes", undefined, { "x-facin-tenant": a.tenant })).status, 401);
  assert.equal((await req("GET", "/api/settings", undefined, { "x-facin-tenant": a.tenant })).status, 401);
  assert.equal((await req("GET", "/api/mensagens", undefined, { "x-facin-tenant": a.tenant })).status, 401);
  const cruzado = await req("GET", "/api/owner/clientes", undefined, { authorization: b.auth.authorization, "x-facin-tenant": a.tenant });
  assert.equal(cruzado.status, 401);
  // Um PIN no Worker não vale mais para empresa nenhuma.
  const comEnv = setup({ FACIN_OWNER_PIN: "1234", FACIN_JWT_SECRET: "segredo-global-do-worker" });
  const envPin = await comEnv.req("POST", "/api/owner/login", { pin: "1234" });
  assert.equal(envPin.status, 401);
  assert.equal((await req("GET", "/api/owner/clientes", undefined, a.auth)).status, 200);
});

test("limite: 5 PINs errados bloqueiam o 6º, até o certo; senha e cadastro também", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "246800" }, COM_SUPORTE)).status, 200);
  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/owner/login", { pin: "111111" }, { "cf-connecting-ip": "203.0.113.9" });
    assert.equal(r.status, 401);
  }
  const bloqueado = await req("POST", "/api/owner/login", { pin: "246800" }, { "cf-connecting-ip": "203.0.113.10" });
  assert.equal(bloqueado.status, 429);
  assert.match(String(bloqueado.body.error), /tentativas|minuto/i);

  const loja = await criarEmpresa(req, "Hidro Senha");
  for (let i = 0; i < 5; i++) {
    assert.equal((await req("POST", "/api/auth/login", { email: loja.email, senha: "errada99" })).status, 401);
  }
  assert.equal((await req("POST", "/api/auth/login", { email: loja.email, senha: "senha123" })).status, 429);

  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/auth/cadastro", { email: `spam${i}@x.com`, senha: "senha123", nome_empresa: `Spam ${i}` }, { "cf-connecting-ip": "203.0.113.50" });
    assert.equal(r.status, 201);
  }
  const sexto = await req("POST", "/api/auth/cadastro", { email: "spam9@x.com", senha: "senha123", nome_empresa: "Spam 9" }, { "cf-connecting-ip": "203.0.113.50" });
  assert.equal(sexto.status, 429);
});

test("isolamento: cliente de outra empresa no corpo é recusado e nomes alheios não vazam no JOIN", async () => {
  const { req, sqlite } = setup();
  const a = await criarEmpresa(req, "Isola A");
  const b = await criarEmpresa(req, "Isola B");
  const doA = await primeiros(req, a.tenant);
  const doB = await primeiros(req, b.tenant);
  const pedidoB = await pedir(req, b.tenant, doB.tipo, { nome: "Cliente Secreto" });
  assert.equal(pedidoB.status, 201);
  const clienteB = (sqlite.prepare("SELECT id FROM clientes WHERE tenant_id = ?").get(b.tenant) as { id: number }).id;

  // Mensagem de A para o cliente de B: recusada, nenhuma linha gravada.
  const msg = await req("POST", "/api/mensagens", { titulo: "Oi", mensagem: "Oi {nome}", cliente_id: clienteB }, a.auth);
  assert.equal(msg.status, 400);
  const gravadas = sqlite.prepare("SELECT COUNT(*) as n FROM mensagens_agendadas WHERE tenant_id = ?").get(a.tenant) as { n: number };
  assert.equal(gravadas.n, 0);

  // Visita de A com o técnico de B: recusada.
  const pedidoA = await pedir(req, a.tenant, doA.tipo);
  const solA = pedidoA.body.solicitacao.id as number;
  const data = proximoDiaUtil();
  const visitaCruzada = await req("POST", "/api/owner/visitas", {
    solicitacao_id: solA, prestador_id: doB.prestador, tipo: "tecnica", data, hora: "09:00",
  }, a.auth);
  assert.equal(visitaCruzada.status, 400);

  // Uma linha antiga que aponte para o técnico/cliente de B não mostra os nomes deles no painel de A.
  sqlite.prepare("UPDATE prestadores SET name = 'Tecnico Secreto' WHERE id = ?").run(doB.prestador);
  const visita = await req("POST", "/api/owner/visitas", {
    solicitacao_id: solA, prestador_id: doA.prestador, tipo: "tecnica", data, hora: "09:00",
  }, a.auth);
  assert.equal(visita.status, 201, JSON.stringify(visita.body));
  sqlite.prepare("UPDATE visitas SET prestador_id = ? WHERE id = ?").run(doB.prestador, visita.body.id);
  sqlite.prepare("UPDATE solicitacoes SET cliente_id = ? WHERE id = ?").run(clienteB, solA);
  for (const path of [`/api/owner/visitas?data=${data}`, `/api/owner/solicitacoes/${solA}`, "/api/owner/solicitacoes", "/api/lembretes"]) {
    const r = await req("GET", path, undefined, a.auth);
    assert.equal(r.status, 200, path);
    const texto = JSON.stringify(r.body);
    assert.ok(!texto.includes("Tecnico Secreto"), `nome do técnico de outra empresa vazou em ${path}`);
    assert.ok(!texto.includes("Cliente Secreto"), `nome do cliente de outra empresa vazou em ${path}`);
  }
});

test("público: consulta por telefone não devolve endereço, descrição nem dados do cliente", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Privado");
  const { tipo } = await primeiros(req, loja.tenant);
  const r = await pedir(req, loja.tenant, tipo, {
    nome: "Maria Sigilo", telefone: "(81) 98888-7777",
    endereco: "Rua Secreta, 77 apto 1201", descricao_problema: "Cofre atrás do quadro vaza",
  });
  assert.equal(r.status, 201);
  const proibidos = ["Rua Secreta", "Cofre", "Maria Sigilo", "81988887777", "endereco", "descricao", "cliente_phone", "total"];
  // Não existe mais lista de pedidos só pelo telefone.
  const lista = await req("GET", `/api/public/minhas-solicitacoes?telefone=81988887777&tenant=${loja.tenant}`);
  assert.equal(lista.status, 404);
  assert.equal(lista.body.solicitacoes, undefined);
  const respostas = [
    r,
    await req("GET", `/api/public/solicitacoes/${r.body.identifier}?telefone=81988887777&tenant=${loja.tenant}`),
    await req("POST", `/api/public/solicitacoes/${r.body.identifier}/cancelar?tenant=${loja.tenant}`, { telefone: "81988887777" }),
  ];
  for (const resp of respostas) {
    assert.equal(resp.status === 200 || resp.status === 201, true, JSON.stringify(resp.body));
    const texto = JSON.stringify(resp.body);
    for (const proibido of proibidos) assert.ok(!texto.includes(proibido), `vazou ${proibido}: ${texto}`);
  }
  assert.equal(respostas[1].body.solicitacao.identifier, r.body.identifier);
  assert.equal(respostas[2].body.solicitacao.status, "cancelada");
  // Sem o telefone certo, nada.
  const errado = await req("GET", `/api/public/solicitacoes/${r.body.identifier}?telefone=81911112222&tenant=${loja.tenant}`);
  assert.equal(errado.status, 404);
});

test("pix: empresa cadastrada nunca usa o Pix do Worker; usa o dela", async () => {
  const { req } = setup({ FACIN_PIX_CHAVE: "123e4567-e89b-12d3-a456-426614174000", FACIN_PIX_NOME: "FACIN", FACIN_PIX_CIDADE: "RECIFE" });
  const loja = await criarEmpresa(req, "Hidro Pix");
  assert.equal((await req("PUT", "/api/settings", { sinal_tipo: "fixo", sinal_valor: 10 }, loja.auth)).status, 200);
  const { tipo } = await primeiros(req, loja.tenant);
  const aprovar = async (telefone: string) => {
    const p = await pedir(req, loja.tenant, tipo, { telefone });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const o = await req("POST", "/api/owner/orcamentos", {
      solicitacao_id: p.body.solicitacao.id,
      itens: [{ descricao: "Troca do sifão", quantidade: 1, valor_unitario: 150, tipo: "mao_de_obra" }],
    }, loja.auth);
    assert.equal(o.status, 201, JSON.stringify(o.body));
    await req("POST", `/api/owner/orcamentos/${o.body.orcamento.id}/enviar`, undefined, loja.auth);
    return req("POST", `/api/owner/orcamentos/${o.body.orcamento.id}/responder`, { resposta: "aprovado", pedir_sinal: true }, loja.auth);
  };
  const semPix = await aprovar("(81) 97777-0001");
  assert.equal(semPix.status, 200, JSON.stringify(semPix.body));
  assert.equal(semPix.body.pix_payload, "", "não pode cair no Pix do Worker");
  const vitrine = await req("GET", `/api/public/loja?tenant=${loja.tenant}`);
  assert.equal(vitrine.body.pix.configurado, false);

  assert.equal((await req("PUT", "/api/settings", { pix_chave: "chave errada" }, loja.auth)).status, 400);
  const salvo = await req("PUT", "/api/settings", { pix_chave: "dona@hidropix.com", pix_nome: "Hidro Pix", pix_cidade: "RECIFE" }, loja.auth);
  assert.equal(salvo.status, 200, JSON.stringify(salvo.body));
  const comPix = await aprovar("(81) 97777-0002");
  assert.equal(comPix.status, 200);
  assert.ok(String(comPix.body.pix_payload).includes("dona@hidropix.com"));
  assert.ok(!String(comPix.body.pix_payload).includes("123e4567"));
  assert.equal((await req("GET", `/api/public/loja?tenant=${loja.tenant}`)).body.pix.configurado, true);
});

test("identificador: solicitações ao mesmo tempo, numa empresa e em duas, não repetem o SOL-N", async () => {
  const { req } = setup();
  const a = await criarEmpresa(req, "Hidro Um");
  const b = await criarEmpresa(req, "Hidro Dois");
  const doA = await primeiros(req, a.tenant);
  const doB = await primeiros(req, b.tenant);
  const pedidos = [a, a, a, b, a, b].map((loja, i) =>
    pedir(req, loja.tenant, loja === a ? doA.tipo : doB.tipo, { telefone: `(81) 96666-000${i}` }));
  const respostas = await Promise.all(pedidos);
  for (const r of respostas) assert.equal(r.status, 201, JSON.stringify(r.body));
  const ids = respostas.map((r) => r.body.identifier as string);
  assert.equal(new Set(ids).size, ids.length, `identificadores repetidos: ${ids.join(", ")}`);
});

test("plano: o dono não marca o pago; só o suporte com o segredo", async () => {
  const segredo = "segredo-do-suporte-123";
  const { req } = setup({ FACIN_SUPORTE_TOKEN: segredo });
  const loja = await criarEmpresa(req, "Hidro Plano");
  const dono = await req("POST", "/api/owner/plano", { plano: "pago" }, loja.auth);
  assert.equal(dono.status, 403);
  assert.equal((await req("GET", "/api/owner/plano", undefined, loja.auth)).body.plano, "gratis");
  const chute = await req("POST", "/api/suporte/plano", { tenant: loja.tenant, plano: "pago" }, { "x-facin-suporte": "chute-chute-chute-123" });
  assert.equal(chute.status, 401);
  const suporte = await req("POST", "/api/suporte/plano", { tenant: loja.tenant, plano: "pago" }, { "x-facin-suporte": segredo });
  assert.equal(suporte.status, 200);
  assert.equal((await req("GET", "/api/owner/plano", undefined, loja.auth)).body.plano, "pago");
});

test("endereço: troca uma vez só, leva tudo junto, e não troca no plano pago", async () => {
  const segredo = "segredo-do-suporte-123";
  const { req, sqlite } = setup({ FACIN_SUPORTE_TOKEN: segredo });
  const loja = await criarEmpresa(req, "Hidro Endereço");
  const { tipo } = await primeiros(req, loja.tenant);
  const p = await pedir(req, loja.tenant, tipo);
  assert.equal(p.status, 201);
  const o = await req("POST", "/api/owner/orcamentos", {
    solicitacao_id: p.body.solicitacao.id,
    itens: [{ descricao: "Serviço", quantidade: 1, valor_unitario: 100, tipo: "mao_de_obra" }],
  }, loja.auth);
  assert.equal(o.status, 201);
  assert.equal((await req("PUT", "/api/settings", { nome: "Hidro Endereço" }, loja.auth)).status, 200);
  // Só linhas soltas de plano grátis e uso no endereço novo: essas podem
  // sumir (bateriam na chave primária). Qualquer outra linha é 409 (teste abaixo).
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano) VALUES ('endereco-novo', 'gratis')").run();
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, metrica, quantidade) VALUES ('endereco-novo', '2026-01', 'orcamentos', 9)").run();
  const troca = await req("POST", "/api/auth/slug", { slug: "endereco-novo" }, loja.auth);
  assert.equal(troca.status, 200, JSON.stringify(troca.body));
  for (const tabela of ["tenant_contas", "owner_auth", "tipos_servico", "clientes", "solicitacoes", "orcamentos", "orcamento_itens", "uso_mensal", "uso_eventos"]) {
    const velho = sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = ?`).get(loja.tenant) as { n: number };
    assert.equal(velho.n, 0, `${tabela} ficou no endereço antigo`);
  }
  const sols = sqlite.prepare("SELECT COUNT(*) as n FROM solicitacoes WHERE tenant_id = 'endereco-novo'").get() as { n: number };
  assert.equal(sols.n, 1, "a solicitação da empresa devia ir junto");
  const usoSolto = sqlite.prepare("SELECT COUNT(*) as n FROM uso_mensal WHERE tenant_id = 'endereco-novo' AND mes = '2026-01'").get() as { n: number };
  assert.equal(usoSolto.n, 0, "o uso solto do endereço novo devia sumir");
  const novoAuth = { authorization: `Bearer ${troca.body.token}`, "x-facin-tenant": "endereco-novo" };
  assert.equal((await req("GET", "/api/owner/plano", undefined, novoAuth)).body.usados, 1);
  const segunda = await req("POST", "/api/auth/slug", { slug: "outro-endereco" }, novoAuth);
  assert.equal(segunda.status, 403);

  const paga = await criarEmpresa(req, "Hidro Pago");
  await req("POST", "/api/suporte/plano", { tenant: paga.tenant, plano: "pago" }, { "x-facin-suporte": segredo });
  const noPago = await req("POST", "/api/auth/slug", { slug: "pago-novo" }, paga.auth);
  assert.equal(noPago.status, 403);
  const semToken = await req("POST", "/api/auth/slug", { slug: "sem-token" }, { "x-facin-tenant": paga.tenant });
  assert.equal(semToken.status, 401);
});

/* ---------- Rodada 2 (revisão independente) ---------- */

/** Empresa antiga, de antes do cadastro: owner_auth e clientes, sem linha em `tenants`. */
function empresaOrfa(sqlite: ReturnType<typeof setup>["sqlite"], slug: string) {
  sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, 'pbkdf2$x$y$z', ?)").run(slug, `segredo-da-${slug}`);
  sqlite.prepare("INSERT INTO clientes (tenant_id, name, phone) VALUES (?, 'Cliente Antigo', '81900000001')").run(slug);
}

function contar(sqlite: ReturnType<typeof setup>["sqlite"], tabela: string, tenant: string): number {
  return (sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = ?`).get(tenant) as { n: number }).n;
}

test("A1: troca de endereço para o de uma empresa antiga (sem linha em tenants) dá 409 e não apaga nada", async () => {
  const { req, sqlite } = setup();
  empresaOrfa(sqlite, "hidro-antiga");
  const atacante = await criarEmpresa(req, "Hidro Nova");
  const troca = await req("POST", "/api/auth/slug", { slug: "hidro-antiga" }, atacante.auth);
  assert.equal(troca.status, 409, JSON.stringify(troca.body));
  assert.equal(troca.body.token, undefined);
  assert.equal(contar(sqlite, "clientes", "hidro-antiga"), 1, "cliente da empresa antiga apagado");
  const auth = sqlite.prepare("SELECT jwt_secret FROM owner_auth WHERE tenant_id = 'hidro-antiga'").get() as { jwt_secret: string };
  assert.equal(auth.jwt_secret, "segredo-da-hidro-antiga", "o acesso da empresa antiga foi trocado");
  // Qualquer dado no endereço (aqui só configurações) também ocupa.
  sqlite.prepare("INSERT INTO configuracoes (tenant_id, nome) VALUES ('so-config', 'Alguém')").run();
  assert.equal((await req("POST", "/api/auth/slug", { slug: "so-config" }, atacante.auth)).status, 409);
  assert.equal(contar(sqlite, "configuracoes", "so-config"), 1);
  // Plano pago sem empresa também não é solto.
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano) VALUES ('pago-solto', 'pago')").run();
  assert.equal((await req("POST", "/api/auth/slug", { slug: "pago-solto" }, atacante.auth)).status, 409);
  // A empresa continua podendo trocar para um endereço livre.
  assert.equal((await req("POST", "/api/auth/slug", { slug: "hidro-livre" }, atacante.auth)).status, 200);
});

test("A1: cadastro com o nome de uma empresa antiga não recebe o endereço nem o token dela", async () => {
  const { req, sqlite } = setup();
  empresaOrfa(sqlite, "hidro-antiga");
  const novo = await criarEmpresa(req, "Hidro Antiga");
  assert.notEqual(novo.tenant, "hidro-antiga");
  // O token novo não abre a empresa antiga.
  const cruzado = await req("GET", "/api/owner/clientes", undefined, { authorization: novo.auth.authorization, "x-facin-tenant": "hidro-antiga" });
  assert.equal(cruzado.status, 401);
  assert.equal(contar(sqlite, "clientes", "hidro-antiga"), 1);
  assert.equal(contar(sqlite, "tenant_contas", "hidro-antiga"), 0);
});

test("A1: a migração cria a linha em tenants das empresas antigas (menos o piloto)", async () => {
  const { readFileSync } = await import("node:fs");
  const { sqlite } = setup();
  empresaOrfa(sqlite, "hidro-antiga");
  sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES ('default', '', 's')").run();
  const sql = readFileSync(new URL("../../migrations/0002_seguranca.sql", import.meta.url), "utf-8");
  for (const linha of sql.split("\n").filter((l) => l.startsWith("INSERT"))) sqlite.exec(linha);
  assert.equal(contar(sqlite, "tenants", "hidro-antiga"), 1);
  assert.equal(contar(sqlite, "tenants", "default"), 0);
});

test("B1: o endereço antigo fica reservado depois da troca", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Reserva");
  const troca = await req("POST", "/api/auth/slug", { slug: "hidro-reserva-nova" }, loja.auth);
  assert.equal(troca.status, 200);
  const outra = await criarEmpresa(req, "Hidro Reserva");
  assert.notEqual(outra.tenant, loja.tenant, "outro cadastro pegou o endereço antigo");
  const terceira = await criarEmpresa(req, "Hidro Terceira");
  assert.equal((await req("POST", "/api/auth/slug", { slug: loja.tenant }, terceira.auth)).status, 409);
});

test("M5: a troca de endereço é uma transação: falhou no meio, nada muda", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Atomica");
  const { tipo } = await primeiros(req, loja.tenant);
  const p = await pedir(req, loja.tenant, tipo);
  assert.equal(p.status, 201);
  sqlite.exec("CREATE TRIGGER falha BEFORE UPDATE OF tenant_id ON visitas BEGIN SELECT RAISE(ABORT, 'falha no meio'); END;");
  sqlite.prepare("INSERT INTO visitas (tenant_id, solicitacao_id, prestador_id, tipo, scheduled_date, start_time) VALUES (?, ?, 1, 'tecnica', '2030-01-01', '09:00')").run(loja.tenant, p.body.solicitacao.id);
  const troca = await req("POST", "/api/auth/slug", { slug: "hidro-atomica-2" }, loja.auth);
  assert.notEqual(troca.status, 200);
  assert.equal(contar(sqlite, "tenants", loja.tenant), 1);
  assert.equal(contar(sqlite, "solicitacoes", loja.tenant), 1);
  assert.equal(contar(sqlite, "tenant_contas", loja.tenant), 1);
  const t = sqlite.prepare("SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?").get(loja.tenant) as { slug_trocado_em: string };
  assert.equal(t.slug_trocado_em, "", "marcou como trocado sem trocar");
});

test("limite: 30 PINs errados ao mesmo tempo, no máximo 5 passam do limite", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "246800" }, COM_SUPORTE)).status, 200);
  const respostas = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    req("POST", "/api/owner/login", { pin: "111111" }, { "cf-connecting-ip": `203.0.113.${i + 1}` })));
  const passaram = respostas.filter((r) => r.status !== 429).length;
  assert.ok(passaram <= 5, `${passaram} tentativas passaram`);
});

test("A2/B3: pedir serviço tem limite por IP; consultar e cancelar também", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Limite");
  const { tipo } = await primeiros(req, loja.tenant);
  const ip = { "cf-connecting-ip": "198.18.0.1" };
  const pedidos = [];
  for (let i = 0; i < 31; i++) {
    pedidos.push(await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, {
      nome: "Cliente", telefone: `(81) 97000-00${String(i).padStart(2, "0")}`, tipo_servico_id: tipo,
      endereco: "Rua A, 10, Centro", descricao_problema: "Vazamento na pia",
    }, ip));
  }
  // LIMITE_PUBLICO: 30 por hora por IP e empresa.
  assert.equal(pedidos.filter((r) => r.status === 201).length, 30);
  assert.equal(pedidos[30].status, 429);
  // Outro IP segue pedindo: não há teto por empresa (um estranho travaria a loja).
  assert.equal((await pedir(req, loja.tenant, tipo)).status, 201);

  // LIMITE_CONSULTA: 20 a cada 15 min por IP e empresa.
  const consultas = [];
  for (let i = 0; i < 21; i++) {
    consultas.push(await req("GET", `/api/public/solicitacoes/SOL-${i + 1}-ABCDEF?telefone=81911112222&tenant=${loja.tenant}`, undefined, { "cf-connecting-ip": "198.18.0.2" }));
  }
  assert.equal(consultas.filter((r) => r.status === 404).length, 20);
  assert.equal(consultas[20].status, 429);
  const cancelar = await req("POST", `/api/public/solicitacoes/SOL-1-ABCDEF/cancelar?tenant=${loja.tenant}`, { telefone: "81970000000" }, { "cf-connecting-ip": "198.18.0.2" });
  assert.equal(cancelar.status, 429);
});

test("B3: rota pública de empresa que não existe dá 404 e não grava nada", async () => {
  const { req, sqlite } = setup();
  for (const path of ["/api/public/loja", "/api/public/tipos-servico", "/api/public/solicitacoes/SOL-1?telefone=81911112222"]) {
    assert.equal((await req("GET", `${path}${path.includes("?") ? "&" : "?"}tenant=nao-existe`)).status, 404, path);
  }
  const p = await req("POST", "/api/public/solicitacoes?tenant=nao-existe", {
    nome: "X", telefone: "(81) 97000-0000", tipo_servico_id: 1, endereco: "Rua A, 10", descricao_problema: "Vazou tudo",
  });
  assert.equal(p.status, 404);
  for (const tabela of ["clientes", "solicitacoes", "tenant_plano", "uso_mensal", "configuracoes"]) {
    assert.equal(contar(sqlite, tabela, "nao-existe"), 0, tabela);
  }
  const tentativas = sqlite.prepare("SELECT COUNT(*) as n FROM tentativas_login WHERE chave LIKE 'pub:nao-existe:%'").get() as { n: number };
  assert.equal(tentativas.n, 0);
  // O piloto continua aberto.
  assert.equal((await req("GET", "/api/public/loja")).status, 200);
});

test("M1: pedido público com o telefone de um cliente não troca o nome nem o endereço dele", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Cadastro");
  const { tipo } = await primeiros(req, loja.tenant);
  assert.equal((await pedir(req, loja.tenant, tipo, { nome: "Ana Verdadeira", telefone: "(81) 93333-2222", endereco: "Rua Certa, 1" })).status, 201);
  const ataque = await pedir(req, loja.tenant, tipo, { nome: "Outra Pessoa", telefone: "(81) 93333-2222", endereco: "Rua Errada, 999", email: "x@x.com" });
  assert.equal(ataque.status, 201);
  const cliente = sqlite.prepare("SELECT name, endereco_padrao, email FROM clientes WHERE tenant_id = ? AND phone = '81933332222'").get(loja.tenant) as Record<string, string>;
  assert.equal(cliente.name, "Ana Verdadeira");
  assert.equal(cliente.endereco_padrao, "Rua Certa, 1");
  assert.equal(cliente.email, "");
  // O pedido guarda o endereço dele e avisa o dono do nome diferente.
  const sol = sqlite.prepare("SELECT endereco, observacoes FROM solicitacoes WHERE tenant_id = ? AND identifier = ?").get(loja.tenant, ataque.body.identifier) as Record<string, string>;
  assert.equal(sol.endereco, "Rua Errada, 999");
  assert.match(sol.observacoes, /Outra Pessoa/);
  // Pelo painel, o dono atualiza o cadastro.
  const painel = await req("POST", "/api/owner/solicitacoes", {
    nome: "Ana Atualizada", telefone: "(81) 93333-2222", tipo_servico_id: tipo, endereco: "Rua Nova, 2", descricao_problema: "Pia entupida",
  }, loja.auth);
  assert.equal(painel.status, 201, JSON.stringify(painel.body));
  const depois = sqlite.prepare("SELECT name FROM clientes WHERE tenant_id = ? AND phone = '81933332222'").get(loja.tenant) as { name: string };
  assert.equal(depois.name, "Ana Atualizada");
});

test("M2: Google não entra nem liga numa conta de e-mail com senha; conta antiga sem senha liga", async (t) => {
  const original = globalThis.fetch;
  let sub = "sub-da-vitima";
  let email = "";
  globalThis.fetch = (async () => new Response(JSON.stringify({
    aud: "cliente.apps.googleusercontent.com", iss: "https://accounts.google.com", sub, email,
    email_verified: "true", exp: String(Math.floor(Date.now() / 1000) + 3600), name: "Vítima",
  }), { status: 200 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: "cliente.apps.googleusercontent.com" });
  // Atacante cadastra o e-mail da vítima com a senha dele.
  const atacante = await criarEmpresa(req, "Hidro Armadilha");
  email = atacante.email;
  const r = await req("POST", "/api/auth/google", { id_token: "token-do-google" });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.token, undefined);
  const conta = sqlite.prepare("SELECT google_sub FROM tenant_contas WHERE email = ?").get(email) as { google_sub: string };
  assert.equal(conta.google_sub, "", "o Google da vítima foi ligado à conta do atacante");
  // Conta antiga sem senha e sem Google (Cloudflare Access): o Google liga e entra.
  sqlite.prepare("INSERT INTO tenants (tenant_id, nome) VALUES ('hidro-access', 'Access')").run();
  sqlite.prepare("INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash, google_sub) VALUES ('hidro-access', 'dono@access.com', 'Dono', '', '')").run();
  email = "dono@access.com";
  sub = "sub-do-dono";
  const antigo = await req("POST", "/api/auth/google", { id_token: "token-do-google" });
  assert.equal(antigo.status, 200, JSON.stringify(antigo.body));
  assert.equal(antigo.body.tenant, "hidro-access");
  // Depois disso entra pelo sub.
  const deNovo = await req("POST", "/api/auth/google", { id_token: "token-do-google" });
  assert.equal(deNovo.body.tenant, "hidro-access");
});

test("B7: cadastro do painel com objeto no corpo dá 400, não 500", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Corpo");
  assert.equal((await req("POST", "/api/owner/clientes", { name: { a: 1 }, phone: "81900000000" }, loja.auth)).status, 400);
  const novo = await req("POST", "/api/owner/clientes", { name: "Zé", phone: "81900000000" }, loja.auth);
  assert.equal(novo.status, 201);
  assert.equal((await req("PUT", `/api/owner/clientes/${novo.body.id}`, { name: ["x"] }, loja.auth)).status, 400);
});
