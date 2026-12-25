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

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...envExtra };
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
  const naoExiste = await req("POST", "/api/owner/setup", { pin: "1234" }, { "x-facin-tenant": "empresa-alheia" });
  assert.equal(naoExiste.status, 404);
  const vitima = await criarEmpresa(req, "Encanador Alvo");
  const ataque = await req("POST", "/api/owner/setup", { pin: "1234" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(ataque.status, 401);
  const row = sqlite.prepare("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?").get(vitima.tenant) as { pin_hash: string };
  assert.equal(row.pin_hash, "", "o PIN da empresa foi criado sem login");
  const login = await req("POST", "/api/owner/login", { pin: "1234" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(login.status, 401);
  // Com o piloto já tendo dono, o `default` também não cria PIN sem token.
  const piloto = await req("POST", "/api/owner/setup", { pin: "1234" });
  assert.equal(piloto.status, 404);
  // Logada na conta, a dona cria o PIN dela (uma vez só).
  const daDona = await req("POST", "/api/owner/setup", { pin: "4321" }, vitima.auth);
  assert.equal(daDona.status, 200);
  const deNovo = await req("POST", "/api/owner/setup", { pin: "9999" }, vitima.auth);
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
  assert.equal((await req("POST", "/api/owner/setup", { pin: "2468" })).status, 200);
  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/owner/login", { pin: "1111" }, { "cf-connecting-ip": "203.0.113.9" });
    assert.equal(r.status, 401);
  }
  const bloqueado = await req("POST", "/api/owner/login", { pin: "2468" }, { "cf-connecting-ip": "203.0.113.10" });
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
  const respostas = [
    r,
    await req("GET", `/api/public/minhas-solicitacoes?telefone=81988887777&tenant=${loja.tenant}`),
    await req("GET", `/api/public/solicitacoes/${r.body.identifier}?telefone=81988887777&tenant=${loja.tenant}`),
    await req("POST", `/api/public/solicitacoes/${r.body.identifier}/cancelar?tenant=${loja.tenant}`, { telefone: "81988887777" }),
  ];
  for (const resp of respostas) {
    assert.equal(resp.status === 200 || resp.status === 201, true, JSON.stringify(resp.body));
    const texto = JSON.stringify(resp.body);
    for (const proibido of proibidos) assert.ok(!texto.includes(proibido), `vazou ${proibido}: ${texto}`);
  }
  assert.equal(respostas[1].body.solicitacoes.length, 1);
  assert.equal(respostas[1].body.solicitacoes[0].identifier, r.body.identifier);
  assert.equal(respostas[3].body.solicitacao.status, "cancelada");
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
  // Linhas soltas no endereço novo (sem dono) bateriam na chave primária: a troca não pode quebrar.
  sqlite.prepare("INSERT INTO configuracoes (tenant_id, nome) VALUES ('endereco-novo', 'Solta')").run();
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano) VALUES ('endereco-novo', 'gratis')").run();
  sqlite.prepare("INSERT INTO solicitacoes (tenant_id, identifier, cliente_id, tipo_servico_id, endereco, descricao_problema) VALUES ('endereco-novo', 'SOL-999', 0, 0, 'x', 'x')").run();
  const troca = await req("POST", "/api/auth/slug", { slug: "endereco-novo" }, loja.auth);
  assert.equal(troca.status, 200, JSON.stringify(troca.body));
  for (const tabela of ["tenant_contas", "owner_auth", "tipos_servico", "clientes", "solicitacoes", "orcamentos", "orcamento_itens", "uso_mensal", "uso_eventos"]) {
    const velho = sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = ?`).get(loja.tenant) as { n: number };
    assert.equal(velho.n, 0, `${tabela} ficou no endereço antigo`);
  }
  const sols = sqlite.prepare("SELECT COUNT(*) as n FROM solicitacoes WHERE tenant_id = 'endereco-novo'").get() as { n: number };
  assert.equal(sols.n, 1, "a solicitação solta do endereço novo devia sumir e a da empresa ficar");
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
