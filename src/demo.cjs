// Modo demonstração (SUPORTE_DEMO=1): dados falsos, sem Supabase.
// A partir da 2ª consulta aparece um procedimento novo e um é reagendado, para ver os avisos.

function dia(delta) {
  const d = new Date();
  d.setDate(d.getDate() + delta);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}
function hora(deltaMin) {
  const d = new Date(Date.now() + deltaMin * 60000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function clienteDemo() {
  let consultas = 0;
  const reagendado = hora(240);
  const base = {
    procedimentos: [
      { id: "p1", cliente: "Mercado Bom Preço", tipo: "Atualização de banco", status: "Pendente", tecnico: "Técnico Demo", data_agendamento: dia(0), horario: hora(12) },
      { id: "p2", cliente: "Farmácia Central", tipo: "Instalação de estação", status: "Pendente", tecnico: "Técnico Demo", data_agendamento: dia(0), horario: hora(150) },
      { id: "p3", cliente: "Loja Juliana Festas", tipo: "Treinamento", status: "Concluído", tecnico: "Técnico Demo", data_agendamento: dia(0), horario: "08:30" },
      { id: "p4", cliente: "Padaria Pão Quente", tipo: "Configuração NFC-e", status: "Pendente", tecnico: "Técnico Demo", data_agendamento: dia(-2), horario: "10:00" },
      { id: "p5", cliente: "Auto Peças Silva", tipo: "Backup", status: "Pendente", tecnico: "Outro Técnico", data_agendamento: dia(0), horario: hora(30) },
    ],
    sped_corrections: [
      { id: "s1", cliente: "Distribuidora Norte", tipo: "ICMS/IPI", competencia: "11/2026", status: "Em correcao", tecnico: "Técnico Demo", data_agendamento: dia(-1), horario_agendamento: "14:00" },
      { id: "s2", cliente: "Mercado Bom Preço", tipo: "PIS/COFINS", competencia: "11/2026", status: "Pendente", tecnico: "Técnico Demo", data_agendamento: dia(3), horario_agendamento: "09:00" },
    ],
    atualizacoes: [
      { id: "a1", tipo: "estacao", cliente: "Farmácia Central", tecnico: "Técnico Demo", data_prevista: dia(0), versao: "5.12", realizada: false },
      { id: "a2", tipo: "banco", cliente: "Padaria Pão Quente", tecnico: "Técnico Demo", data_prevista: dia(1), versao: "5.12", realizada: false },
    ],
  };
  return {
    sessao: null,
    async entrar() {
      this.sessao = { user: { id: "demo", email: "demo@exemplo" }, refresh_token: "x", access_token: "x", expires_at: 9e9 };
    },
    async restaurar() {},
    async renovar() {},
    async sair() { this.sessao = null; },
    async select(tabela) {
      // SUPORTE_DEMO_PAPEL=admin: entra como administrador sem registros próprios (visão geral da equipe)
      if (tabela === "perfis") {
        return process.env.SUPORTE_DEMO_PAPEL === "admin"
          ? [{ nome: "Admin Demo", email: "demo@exemplo", papel: "admin", ativo: true }]
          : [{ nome: "Técnico Demo", email: "demo@exemplo", papel: "tecnico", ativo: true }];
      }
      if (tabela === "tecnicos") return [{ nome: "Técnico Demo", email: process.env.SUPORTE_DEMO_PAPEL === "admin" ? "" : "demo@exemplo" }, { nome: "Outro Técnico", email: "" }];
      if (tabela === "procedimentos") consultas++;
      const linhas = JSON.parse(JSON.stringify(base[tabela] || []));
      if (tabela === "procedimentos" && consultas >= 2) {
        linhas.push({ id: "p9", cliente: "Supermercado Estrela", tipo: "Suporte remoto", status: "Pendente", tecnico: "Técnico Demo", data_agendamento: dia(1), horario: "15:00" });
        linhas.find((p) => p.id === "p2").horario = reagendado;
      }
      return linhas;
    },
  };
}

module.exports = { clienteDemo };
