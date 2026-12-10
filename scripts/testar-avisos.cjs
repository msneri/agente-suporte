// Testes da lógica de avisos (src/avisos.cjs), sem rede.  Uso: npm run testar
const assert = require("node:assert/strict");
const av = require("../src/avisos.cjs");

let ok = 0;
function caso(nome, fn) {
  try {
    fn();
    ok++;
    console.log("  ok  " + nome);
  } catch (e) {
    console.log("  FALHOU  " + nome + "\n        " + e.message);
    process.exitCode = 1;
  }
}

const agora = new Date(2026, 11, 10, 9, 50); // 10/12/2026 09:50
const cfg = { antecedenciaMin: 15, horaResumo: "08:00" };
const proc = (id, extra) => ({ id, cliente: "Cliente " + id, tipo: "Atualização de banco", status: "Pendente", tecnico: "Ana", data_agendamento: "10/12/2026", horario: "10:00", ...extra });
const itensDe = (procedimentos, sped = [], atualizacoes = []) => av.montarItens({ procedimentos, sped, atualizacoes });

caso("datas nos 3 formatos", () => {
  assert.equal(av.dataChave("10/12/2026"), "20261210");
  assert.equal(av.dataChave("10122026"), "20261210");
  assert.equal(av.dataChave("2026-12-10"), "20261210");
  assert.equal(av.dataChave(""), "");
  assert.equal(av.horarioNormal("9h"), "09:00");
  assert.equal(av.horarioNormal("14h30"), "14:30");
  assert.equal(av.horarioNormal("25:00"), "");
});

caso("status finais (com e sem acento)", () => {
  const i = itensDe([proc(1, { status: "Concluído" }), proc(2, { status: "Cancelado" }), proc(3)],
    [{ id: 9, status: "Corrigido" }, { id: 8, status: "Em correcao" }], [{ id: 7, realizada: true }]);
  assert.deepEqual(i.map((x) => x.finalizado), [true, true, false, true, false, true]);
});

caso("primeira execução: memoriza sem avisar novos, mas lembra o que está para começar", () => {
  const r = av.calcularAvisos(itensDe([proc(1), proc(2, { horario: "15:00" })]), {}, agora, cfg);
  const tipos = r.avisos.map((a) => a.tipo).sort();
  assert.deepEqual(tipos, ["lembrete", "resumo"]);
  assert.equal(r.estado.iniciado, true);
  assert.equal(Object.keys(r.estado.assinaturas).length, 2);
});

caso("registro novo e reagendado avisam uma vez", () => {
  const e1 = av.calcularAvisos(itensDe([proc(1, { horario: "15:00" })]), {}, agora, cfg).estado;
  const r = av.calcularAvisos(itensDe([proc(1, { horario: "16:00" }), proc(2, { data_agendamento: "11/12/2026" })]), e1, agora, cfg);
  assert.deepEqual(r.avisos.map((a) => a.tipo).sort(), ["novo", "reagendado"]);
  const r2 = av.calcularAvisos(itensDe([proc(1, { horario: "16:00" }), proc(2, { data_agendamento: "11/12/2026" })]), r.estado, agora, cfg);
  assert.equal(r2.avisos.length, 0);
});

caso("novo já finalizado não avisa", () => {
  const e1 = av.calcularAvisos([], { iniciado: true, resumoDia: "20261210" }, agora, cfg).estado;
  const r = av.calcularAvisos(itensDe([proc(5, { status: "Concluido", horario: "18:00" })]), e1, agora, cfg);
  assert.equal(r.avisos.length, 0);
});

caso("lembrete: só dentro da antecedência e uma vez", () => {
  const est = { resumoDia: "20261210" };
  const longe = av.calcularAvisos(itensDe([proc(1, { horario: "11:00" })]), est, agora, cfg);
  assert.equal(longe.avisos.length, 0);
  const perto = av.calcularAvisos(itensDe([proc(1, { horario: "10:00" })]), longe.estado, agora, cfg);
  assert.equal(perto.avisos.length, 2); // reagendado + lembrete
  const lem = perto.avisos.find((a) => a.tipo === "lembrete");
  assert.equal(lem.titulo, "Em 10 min · 10:00");
  const de_novo = av.calcularAvisos(itensDe([proc(1, { horario: "10:00" })]), perto.estado, agora, cfg);
  assert.equal(de_novo.avisos.length, 0);
});

caso("resumo: uma vez por dia e só depois da hora", () => {
  const cedo = new Date(2026, 11, 10, 7, 30);
  const r1 = av.calcularAvisos(itensDe([proc(1, { horario: "" })]), { iniciado: true }, cedo, cfg);
  assert.equal(r1.avisos.filter((a) => a.tipo === "resumo").length, 0);
  const r2 = av.calcularAvisos(itensDe([proc(1, { horario: "" })]), r1.estado, agora, cfg);
  assert.equal(r2.avisos.filter((a) => a.tipo === "resumo").length, 1);
  const r3 = av.calcularAvisos(itensDe([proc(1, { horario: "" })]), r2.estado, agora, cfg);
  assert.equal(r3.avisos.length, 0);
  const amanha = av.calcularAvisos(itensDe([proc(1, { horario: "" })]), r3.estado, new Date(2026, 11, 11, 8, 1), cfg);
  const res = amanha.avisos.find((a) => a.tipo === "resumo");
  assert.ok(res && res.atrasados === 1, "no dia seguinte o item vira atrasado");
});

caso("resumo desligado com horaResumo vazio", () => {
  const r = av.calcularAvisos(itensDe([proc(1, { horario: "" })]), {}, agora, { ...cfg, horaResumo: "" });
  assert.equal(r.avisos.length, 0);
});

caso("filtro por técnico ignora acento e caixa", () => {
  const i = itensDe([proc(1, { tecnico: "João Silva" }), proc(2, { tecnico: "Maria" })]);
  assert.deepEqual(av.filtrarPorTecnico(i, "joao silva").map((x) => x.chave), ["proc:1"]);
  assert.deepEqual(av.filtrarPorTecnico(i, ""), []);
});

caso("troca de técnico vira aviso de atribuição", () => {
  const e1 = av.calcularAvisos(itensDe([proc(1, { tecnico: "Ana", horario: "17:00" })]), { resumoDia: "20261210" }, agora, cfg).estado;
  const r = av.calcularAvisos(itensDe([proc(1, { tecnico: "Bruno", horario: "17:00" })]), e1, agora, cfg);
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0].titulo, /atribuído a Bruno/);
});

caso("visão do dia: hoje, atrasados e próximos", () => {
  const v = av.visaoDoDia(itensDe([
    proc(1), proc(2, { data_agendamento: "09/12/2026" }), proc(3, { data_agendamento: "08/12/2026", status: "Concluído" }),
    proc(4, { data_agendamento: "12/12/2026" }),
  ]), agora);
  assert.deepEqual([v.hoje.length, v.atrasados.length, v.proximos.length], [1, 1, 1]);
});

caso("visão geral: totais e quadro por técnico (atrasados primeiro)", () => {
  const g = av.visaoGeral(itensDe([
    proc(1, { tecnico: "Ana" }), proc(2, { tecnico: "Ana", status: "Concluído" }),
    proc(3, { tecnico: "Bruno", data_agendamento: "08/12/2026" }), proc(4, { tecnico: "bruno", data_agendamento: "12/12/2026" }),
    proc(5, { tecnico: "", data_agendamento: "15/12/2026" }), proc(6, { tecnico: "Caio", data_agendamento: "01/12/2026", status: "Cancelado" }),
  ]), agora);
  assert.deepEqual(g.porTecnico.map((x) => x.tecnico), ["Bruno", "Ana", "Sem técnico"]);
  assert.deepEqual(g.porTecnico[0], { tecnico: "Bruno", hoje: 0, feitosHoje: 0, atrasados: 1, proximos: 1 });
  assert.deepEqual(g.totais, { hoje: 1, feitosHoje: 1, atrasados: 1, proximos: 2, tecnicos: 3 });
});

caso("visão geral: sem lembretes e resumo da equipe", () => {
  const r = av.calcularAvisos(itensDe([proc(1, { tecnico: "Ana" }), proc(2, { tecnico: "Bruno", data_agendamento: "09/12/2026" })]),
    {}, agora, { ...cfg, geral: true });
  assert.deepEqual(r.avisos.map((a) => a.tipo), ["resumo"]);
  assert.equal(r.avisos[0].titulo, "Visão geral da equipe");
  assert.equal(r.avisos[0].texto, "1 pendente hoje · 1 atrasado · 2 técnicos");
  assert.equal(r.avisos[0].porTecnico.length, 2);
});

console.log(`\n${ok} caso(s) ok`);
