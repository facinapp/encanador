import test from "node:test";
import assert from "node:assert/strict";
import { canTransition, statusLabel, ALLOWED_TRANSITIONS } from "./lib/solicitacoes.ts";
import { calcularSinal } from "./lib/retencao.ts";
import { temConflito } from "./lib/visitas.ts";
import { makeTestDb } from "./test-db.ts";
import { bindDatabase } from "./db.ts";
import { ensureSeeded } from "./seed.ts";
import { createSolicitacao } from "./lib/create-solicitacao.ts";
import { agendarVisita } from "./lib/visitas.ts";

test("solicitacoes: transições permitidas do fluxo", () => {
  assert.equal(canTransition("solicitada", "orcamento_enviado"), true);
  assert.equal(canTransition("solicitada", "visita_agendada"), true);
  assert.equal(canTransition("solicitada", "concluida"), false);
  assert.equal(canTransition("orcamento_enviado", "aprovada"), true);
  assert.equal(canTransition("orcamento_enviado", "recusada"), true);
  assert.equal(canTransition("aprovada", "visita_agendada"), true);
  assert.equal(canTransition("visita_agendada", "concluida"), true);
  assert.equal(canTransition("concluida", "aprovada"), false);
  assert.equal(canTransition("cancelada", "solicitada"), false);
  assert.equal(statusLabel("orcamento_enviado"), "Orçamento enviado");
  assert.ok(ALLOWED_TRANSITIONS.solicitada.includes("cancelada"));
});

test("retencao: sinal fixo e percentual", () => {
  assert.equal(calcularSinal("nenhum", 50, 200), 0);
  assert.equal(calcularSinal("fixo", 50, 200), 50);
  assert.equal(calcularSinal("fixo", 300, 200), 200);
  assert.equal(calcularSinal("percentual", 10, 200), 20);
  assert.equal(calcularSinal("percentual", 100, 200), 200);
  assert.equal(calcularSinal("fixo", 50, 0), 0);
});

test("visitas: temConflito detecta sobreposição de horário do técnico", async () => {
  const { db } = makeTestDb();
  bindDatabase(db);
  await ensureSeeded();
  const a = await createSolicitacao({
    tenant: "default", nome: "Cliente A", telefone: "81999990001",
    tipoServicoId: 1, endereco: "Rua A, 1 — Centro", descricaoProblema: "Vazamento na cozinha",
  });
  assert.equal(a.ok, true);
  const date = "2027-06-15"; // terça
  const v = await agendarVisita({
    tenant: "default", solicitacaoId: a.solicitacaoId!, prestadorId: 1,
    tipo: "tecnica", data: date, hora: "10:00", duracaoMin: 60,
  });
  assert.equal(v.ok, true);
  assert.equal(await temConflito("default", 1, date, "10:00", "11:00"), true);
  assert.equal(await temConflito("default", 1, date, "10:30", "11:30"), true);
  assert.equal(await temConflito("default", 1, date, "11:00", "12:00"), false);
  assert.equal(await temConflito("default", 2, date, "10:00", "11:00"), false);
});
