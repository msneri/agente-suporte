// Lógica pura dos avisos (sem Electron, sem rede): testável com node.
// Entrada: linhas cruas do Supabase + estado salvo + agora + config.
// Saída: avisos a mostrar + estado novo.

const FINAIS = {
  proc: ["concluido", "cancelado"],
  sped: ["corrigido", "entregue"],
};

function normalizar(v) {
  return String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// Datas do Gestão Suporte: DD/MM/YYYY (padrão), DDMMYYYY ou YYYY-MM-DD. Retorna "YYYYMMDD" ou "".
function dataChave(v) {
  const s = String(v || "").trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return m[3] + m[2] + m[1];
  m = s.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (m) return m[3] + m[2] + m[1];
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + m[2] + m[3];
  return "";
}

function chaveDoDia(d) {
  return String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
}

function formatarChave(k) {
  return k ? `${k.slice(6, 8)}/${k.slice(4, 6)}/${k.slice(0, 4)}` : "";
}

// "14:30", "14h", "14h30", "9:00" → "HH:MM"; senão "".
function horarioNormal(v) {
  const m = String(v || "").trim().match(/^(\d{1,2})\s*[:hH]\s*(\d{2})?/);
  if (!m) return "";
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return "";
  return String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0");
}

function montarItens({ procedimentos = [], sped = [], atualizacoes = [] }) {
  const itens = [];
  for (const p of procedimentos) {
    itens.push({
      chave: "proc:" + p.id,
      tipo: "proc",
      cliente: p.cliente || "",
      descricao: p.tipo || "Procedimento",
      tecnico: p.tecnico || "",
      data: dataChave(p.data_agendamento),
      horario: horarioNormal(p.horario),
      status: p.status || "",
      finalizado: FINAIS.proc.includes(normalizar(p.status)),
    });
  }
  for (const s of sped) {
    itens.push({
      chave: "sped:" + s.id,
      tipo: "sped",
      cliente: s.cliente || "",
      descricao: ["SPED", s.tipo, s.competencia].filter(Boolean).join(" · "),
      tecnico: s.tecnico || "",
      data: dataChave(s.data_agendamento),
      horario: horarioNormal(s.horario_agendamento),
      status: s.status === "Em correcao" ? "Em correção" : s.status || "",
      finalizado: FINAIS.sped.includes(normalizar(s.status)),
    });
  }
  for (const a of atualizacoes) {
    itens.push({
      chave: "atu:" + a.id,
      tipo: "atu",
      cliente: a.cliente || "",
      descricao: [`Atualização de ${a.tipo === "estacao" ? "estações" : "banco"}`, a.versao].filter(Boolean).join(" · "),
      tecnico: a.tecnico || "",
      data: dataChave(a.data_prevista),
      horario: "",
      status: a.realizada ? "Realizada" : "Pendente",
      finalizado: a.realizada === true,
    });
  }
  return itens;
}

function filtrarPorTecnico(itens, nomeTecnico) {
  const meu = normalizar(nomeTecnico);
  if (!meu) return [];
  return itens.filter((i) => normalizar(i.tecnico) === meu);
}

function assinatura(i) {
  return [i.data, i.horario, normalizar(i.tecnico)].join("|");
}

function minutosDoDia(hhmm) {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

function ordenar(itens) {
  return itens.slice().sort((a, b) => (a.data + (a.horario || "99:99")).localeCompare(b.data + (b.horario || "99:99")));
}

// Visão do dia (usada pelo painel e pelo resumo).
function visaoDoDia(itens, agora) {
  const hoje = chaveDoDia(agora);
  const pendentes = itens.filter((i) => !i.finalizado);
  return {
    hoje: ordenar(itens.filter((i) => i.data === hoje)),
    atrasados: ordenar(pendentes.filter((i) => i.data && i.data < hoje)),
    proximos: ordenar(pendentes.filter((i) => i.data > hoje)).slice(0, 30),
    semData: pendentes.filter((i) => !i.data && i.tipo !== "proc").length,
  };
}

// Visão geral da equipe (administrador sem registros próprios): totais e quadro por técnico.
const SEM_TECNICO = "Sem técnico";
function visaoGeral(itens, agora) {
  const hoje = chaveDoDia(agora);
  const grupos = new Map();
  for (const i of itens) {
    const nome = String(i.tecnico || "").trim() || SEM_TECNICO;
    const k = normalizar(nome);
    if (!grupos.has(k)) grupos.set(k, { tecnico: nome, hoje: 0, feitosHoje: 0, atrasados: 0, proximos: 0 });
    const g = grupos.get(k);
    if (i.data === hoje) i.finalizado ? g.feitosHoje++ : g.hoje++;
    else if (!i.finalizado && i.data && i.data < hoje) g.atrasados++;
    else if (!i.finalizado && i.data > hoje) g.proximos++;
  }
  const porTecnico = [...grupos.values()]
    .filter((g) => g.hoje || g.feitosHoje || g.atrasados || g.proximos)
    .sort((a, b) => b.atrasados - a.atrasados || b.hoje - a.hoje || a.tecnico.localeCompare(b.tecnico, "pt-BR"));
  const soma = (c) => porTecnico.reduce((t, g) => t + g[c], 0);
  return {
    porTecnico,
    totais: { hoje: soma("hoje"), feitosHoje: soma("feitosHoje"), atrasados: soma("atrasados"), proximos: soma("proximos"), tecnicos: porTecnico.length },
  };
}

function plural(n, um, varios) {
  return `${n} ${n === 1 ? um : varios}`;
}

/**
 * @param itens   itens já filtrados (do técnico ou todos)
 * @param estado  { iniciado, assinaturas: {chave: sig}, lembretes: {k: dia}, resumoDia }
 * @param agora   Date
 * @param cfg     { antecedenciaMin, horaResumo: "HH:MM" | "", avisarNovos, avisarReagendados,
 *                  geral: true = visão geral do administrador (sem lembretes; resumo da equipe) }
 */
function calcularAvisos(itens, estado, agora, cfg) {
  const est = {
    iniciado: !!(estado && estado.iniciado),
    assinaturas: { ...((estado && estado.assinaturas) || {}) },
    lembretes: { ...((estado && estado.lembretes) || {}) },
    resumoDia: (estado && estado.resumoDia) || "",
  };
  const avisos = [];
  const hoje = chaveDoDia(agora);
  const agoraMin = agora.getHours() * 60 + agora.getMinutes();
  const antecedencia = Number(cfg.antecedenciaMin ?? 15);

  // 1) Novos e reagendados (a primeira execução só memoriza, não avisa o que já existia).
  const presentes = new Set();
  for (const i of itens) {
    presentes.add(i.chave);
    const sig = assinatura(i);
    const antes = est.assinaturas[i.chave];
    if (est.iniciado && !i.finalizado) {
      if (antes === undefined && cfg.avisarNovos !== false) {
        avisos.push({ tipo: "novo", item: i, titulo: "Novo " + nomeTipo(i.tipo), texto: quando(i) });
      } else if (antes !== undefined && antes !== sig && cfg.avisarReagendados !== false) {
        const [dAntes, hAntes, tAntes] = antes.split("|");
        if (tAntes !== normalizar(i.tecnico)) {
          avisos.push({ tipo: "novo", item: i, titulo: nomeTipo(i.tipo, true) + " atribuído a " + (i.tecnico || "ninguém"), texto: quando(i) });
        } else if (dAntes !== i.data || hAntes !== i.horario) {
          avisos.push({ tipo: "reagendado", item: i, titulo: "Reagendado", texto: "De " + quando({ data: dAntes, horario: hAntes }) + " para " + quando(i) });
        }
      }
    }
    est.assinaturas[i.chave] = sig;
  }
  for (const k of Object.keys(est.assinaturas)) if (!presentes.has(k)) delete est.assinaturas[k];

  // 2) Lembrete antes do horário (só hoje, com horário, até 10 min depois de começar).
  // Na visão geral não há lembretes: o horário é do técnico, não do administrador.
  for (const i of cfg.geral ? [] : itens) {
    if (i.finalizado || i.data !== hoje || !i.horario) continue;
    const falta = minutosDoDia(i.horario) - agoraMin;
    const k = i.chave + "@" + i.data + " " + i.horario;
    if (falta <= antecedencia && falta >= -10 && !est.lembretes[k]) {
      est.lembretes[k] = hoje;
      if (est.iniciado || falta >= 0) {
        avisos.push({
          tipo: "lembrete",
          item: i,
          titulo: falta > 0 ? `Em ${falta} min · ${i.horario}` : falta === 0 ? `Agora · ${i.horario}` : `Começou às ${i.horario}`,
          texto: i.descricao,
          fixo: true,
        });
      }
    }
  }
  for (const [k, dia] of Object.entries(est.lembretes)) if (dia !== hoje) delete est.lembretes[k];

  // 3) Resumo do dia (uma vez por dia, a partir da hora configurada).
  const horaResumo = horarioNormal(cfg.horaResumo);
  if (horaResumo && est.resumoDia !== hoje && agoraMin >= minutosDoDia(horaResumo)) {
    est.resumoDia = hoje;
    if (cfg.geral) {
      const g = visaoGeral(itens, agora);
      const t = g.totais;
      if (t.hoje || t.atrasados || t.proximos) {
        avisos.push({
          tipo: "resumo",
          titulo: "Visão geral da equipe",
          texto: [
            plural(t.hoje, "pendente hoje", "pendentes hoje"),
            t.atrasados ? plural(t.atrasados, "atrasado", "atrasados") : "",
            plural(t.tecnicos, "técnico", "técnicos"),
          ].filter(Boolean).join(" · "),
          porTecnico: g.porTecnico.slice(0, 8),
          atrasados: t.atrasados,
          fixo: true,
        });
      }
    } else {
      const v = visaoDoDia(itens, agora);
      const pendHoje = v.hoje.filter((i) => !i.finalizado);
      if (pendHoje.length || v.atrasados.length) {
        avisos.push({
          tipo: "resumo",
          titulo: "Seu dia",
          texto: [
            plural(pendHoje.length, "pendente", "pendentes") + " hoje",
            v.atrasados.length ? plural(v.atrasados.length, "atrasado", "atrasados") : "",
          ].filter(Boolean).join(" · "),
          lista: [...pendHoje, ...v.atrasados].slice(0, 8),
          atrasados: v.atrasados.length,
          fixo: true,
        });
      }
    }
  }

  est.iniciado = true;
  return { avisos, estado: est };
}

function nomeTipo(tipo, maiuscula) {
  const n = { proc: "procedimento", sped: "SPED", atu: "atualização" }[tipo] || "registro";
  return maiuscula ? n.charAt(0).toUpperCase() + n.slice(1) : n;
}

function quando(i) {
  if (!i.data) return "sem data";
  return formatarChave(i.data) + (i.horario ? " às " + i.horario : "");
}

module.exports = {
  normalizar,
  dataChave,
  chaveDoDia,
  formatarChave,
  horarioNormal,
  montarItens,
  filtrarPorTecnico,
  visaoDoDia,
  visaoGeral,
  calcularAvisos,
  quando,
};
