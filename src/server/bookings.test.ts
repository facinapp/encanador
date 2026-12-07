import test from "node:test";
import assert from "node:assert/strict";
import { bindDatabase } from "./db.ts";
import { makeTestDb } from "./test-db.ts";
import { ensureSeeded } from "./seed.ts";
import {
  canTransition, calcularComissao, caixaDoDia, resumoDoDia, statusLabel,
} from "./lib/bookings.ts";
import { run } from "./db.ts";

async function freshDb() {
  const { db } = makeTestDb();
  bindDatabase(db);
  await ensureSeeded();
  return db;
}

test("bookings: máquina de status — transições permitidas e proibidas", () => {
  assert.equal(canTransition("agendado", "confirmado"), true);
  assert.equal(canTransition("agendado", "cancelado"), true);
  assert.equal(canTransition("agendado", "lista_espera"), true);
  assert.equal(canTransition("agendado", "concluido"), false);
  assert.equal(canTransition("confirmado", "concluido"), true);
  assert.equal(canTransition("confirmado", "agendado"), false);
  assert.equal(canTransition("concluido", "cancelado"), false);
  assert.equal(canTransition("cancelado", "agendado"), false);
  assert.equal(canTransition("lista_espera", "agendado"), true);
  assert.equal(canTransition("lista_espera", "concluido"), false);
  assert.equal(statusLabel("agendado"), "Agendado");
  assert.equal(statusLabel("lista_espera"), "Lista de espera");
  assert.equal(statusLabel("concluido"), "Concluído");
});

test("bookings: comissão arredonda para centavos", () => {
  assert.equal(calcularComissao(45, 30), 13.5);
  assert.equal(calcularComissao(100, 10), 10);
  assert.equal(calcularComissao(33.33, 30), 10);
  assert.equal(calcularComissao(0, 30), 0);
});

test("bookings: caixa do dia soma só concluídos, por forma e por professor", async () => {
  await freshDb();
  const date = "2027-01-15";
  await run(
    "INSERT INTO agendamentos (tenant_id, identifier, aluno_id, aula_id, professor_id, scheduled_date, start_time, end_time, status, total, forma_pagamento, comissao_valor) VALUES ('default', 'AGD-1', 1, 1, 1, ?, '08:00', '09:00', 'concluido', 45, 'pix', 13.5)",
    [date],
  );
  await run(
    "INSERT INTO agendamentos (tenant_id, identifier, aluno_id, aula_id, professor_id, scheduled_date, start_time, end_time, status, total, forma_pagamento, comissao_valor) VALUES ('default', 'AGD-2', 2, 2, 2, ?, '09:00', '09:50', 'concluido', 60, 'dinheiro', 18)",
    [date],
  );
  await run(
    "INSERT INTO agendamentos (tenant_id, identifier, aluno_id, aula_id, professor_id, scheduled_date, start_time, end_time, status, total) VALUES ('default', 'AGD-3', 3, 1, 1, ?, '10:00', '11:00', 'agendado', 45)",
    [date],
  );
  await run(
    "INSERT INTO agendamento_produtos (tenant_id, agendamento_id, produto_id, quantidade, preco_unitario, forma_pagamento, created_at) VALUES ('default', 1, 1, 1, 89.9, 'pix', ?)",
    [`${date}T10:00:00`],
  );
  const caixa = await caixaDoDia("default", date);
  assert.equal(caixa.total, 45 + 60 + 89.9);
  assert.equal(caixa.por_forma.pix, 45 + 89.9);
  assert.equal(caixa.por_forma.dinheiro, 60);
  assert.equal(caixa.aulas, 2);
  assert.equal(caixa.produtos, 1);
  assert.equal(caixa.comissao_por_professor.length, 2);
  const camila = caixa.comissao_por_professor.find((c) => c.professor_name === "Camila Duarte");
  assert.equal(camila?.comissao, 13.5);
  assert.equal(camila?.atendimentos, 1);
  const resumo = await resumoDoDia("default", date);
  assert.equal(resumo.total, 3);
  assert.equal(resumo.por_status.concluido, 2);
  assert.equal(resumo.por_status.agendado, 1);
  assert.equal(resumo.receita, caixa.total);
});
