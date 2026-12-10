// Pílula + cartões no canto inferior direito (mesmo comportamento do Assistente de Vendas).
const ponte = window.api;
const raiz = document.getElementById("raiz");
const MAX_AVISOS = 3;
const DURACAO_MS = 25000;
const ROTULOS = { lembrete: "⏰ Lembrete", novo: "🆕 Novo", reagendado: "📅 Reagendado", resumo: "📋 Resumo do dia" };
const TIPOS = { proc: "Proc", sped: "SPED", atu: "Atualização" };

let est = null; // estado vindo do processo principal
let aberto = false; // cartão da agenda visível?
let animarAgenda = false;
let avisos = []; // cartões de aviso na tela: { uid, a, nova, timer }
let fila = []; // avisos esperando espaço
let seq = 0;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dataCurta = (k) => (k ? `${k.slice(6, 8)}/${k.slice(4, 6)}` : "");
const hora = (d) => new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
function hojeChave() {
  const d = new Date();
  return String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
}

new ResizeObserver(() => ponte.altura(raiz.getBoundingClientRect().height + 2)).observe(raiz);

// Só a pílula e os cartões pegam o mouse; o resto da janela (transparente) deixa o clique passar
// para o sistema que está por baixo.
let sobreConteudo = false;
function marcarSobre(v) {
  if (v === sobreConteudo) return;
  sobreConteudo = v;
  ponte.mouseSobre(v);
}
document.addEventListener("mousemove", (e) => marcarSobre(!!e.target.closest(".cartao, .pilula")));
document.addEventListener("mouseleave", () => marcarSobre(false));

// ── desenho ─────────────────────────────────────────────────────────────────
function itemHtml(i, comData) {
  const atrasado = comData && i.data && i.data < hojeChave();
  const q = comData ? dataCurta(i.data) + (i.horario ? `<br>${i.horario}` : "") : i.horario || "—";
  const tec = est.escopo === "todos" && i.tecnico ? " · " + esc(i.tecnico) : "";
  return `<div class="it ${i.finalizado ? "feito" : ""} ${atrasado ? "atr" : ""}">
    <div class="q">${q}</div>
    <div><span class="cli">${esc(i.cliente)}</span><span class="tag ${i.tipo}">${TIPOS[i.tipo] || ""}</span>
      <div class="des">${esc(i.descricao)}${tec}</div><div class="st">${esc(i.status)}</div></div></div>`;
}

// Quadro da equipe (visão geral do administrador): uma linha por técnico.
function equipeHtml(porTecnico) {
  if (!porTecnico.length) return `<div class="vazio">Nenhum registro em aberto na equipe.</div>`;
  return `<div class="equipe"><div class="eq cab-eq"><span class="nome">Técnico</span><span>Hoje</span><span>Atras.</span><span>Próx.</span></div>` +
    porTecnico.map((g) => `<div class="eq">
      <span class="nome" title="${esc(g.tecnico)}">${esc(g.tecnico)}</span>
      <span title="${g.feitosHoje} concluído(s) hoje">${g.hoje}${g.feitosHoje ? `<small>+${g.feitosHoje}✓</small>` : ""}</span>
      <span class="${g.atrasados ? "alerta" : "zero"}">${g.atrasados}</span>
      <span class="${g.proximos ? "" : "zero"}">${g.proximos}</span></div>`).join("") + `</div>`;
}

function agendaHtml() {
  const u = est.usuario;
  const v = est.visao || { hoje: [], atrasados: [], proximos: [] };
  const pend = v.hoje.filter((i) => !i.finalizado).length;
  let faixa = "";
  if (est.situacao === "erro") faixa = `<div class="faixa erro">Sem conexão: ${esc(est.mensagem)}. Tentando de novo…</div>`;
  else if (u.papel !== "tecnico" && u.papel !== "admin")
    faixa = `<div class="faixa">Seu perfil não tem acesso a procedimentos, SPED e atualizações, então não haverá avisos.</div>`;
  else if (est.escopo === "meus" && u.papel === "tecnico" && !u.vinculadoPorEmail && est.totalItens === 0)
    faixa = `<div class="faixa">Seu usuário não está vinculado a um técnico (peça ao administrador em Usuários → Técnico vinculado).</div>`;
  const secao = (titulo, itens, comData, vazio, classe = "") =>
    `<div class="secao ${classe}">${titulo}</div>` + (itens.length ? itens.map((i) => itemHtml(i, comData)).join("") : `<div class="vazio">${vazio}</div>`);
  const geral = est.escopo === "todos" && est.geral;
  const titulo = geral ? "📊 Visão geral da equipe" : "🔔 Agenda · " + esc(u.tecnico || u.nome || u.email);
  return `
    <div class="cartao ${animarAgenda ? "entra" : ""}" id="agenda">
      <div class="cab ${est.situacao === "erro" ? "erro" : ""}">
        <div class="tit"><b>${titulo}</b>
          <small>${est.situacao === "ok" ? `<span class="vivo"></span> atualizado às ${hora(est.atualizadoEm)}` : est.situacao === "erro" ? "reconectando…" : "carregando…"}${est.demo ? " · DEMONSTRAÇÃO" : ""}</small></div>
        <button class="x" data-acao="fechar-agenda" title="Fechar">×</button>
      </div>
      ${faixa}
      <div class="numeros">
        <div><strong>${pend}</strong><span>pendentes hoje</span></div>
        <div class="${v.atrasados.length ? "alerta" : ""}"><strong>${v.atrasados.length}</strong><span>atrasados</span></div>
        <div><strong>${v.proximos.length}</strong><span>próximos</span></div>
      </div>
      <div class="lista" id="lista">
        ${geral ? `<div class="secao">Por técnico</div>${equipeHtml(est.geral.porTecnico)}` : ""}
        ${secao("Hoje", v.hoje, false, "Nada agendado para hoje.")}
        ${v.atrasados.length ? secao("Atrasados", v.atrasados, true, "", "atr") : ""}
        ${secao("Próximos dias", v.proximos, true, "Nada agendado.")}
      </div>
      <div class="rodape"><span>${{ admin: "Administrador", tecnico: "Técnico", consulta: "Consulta", qualidade: "Qualidade" }[u.papel] || u.papel}</span>
        <span>${est.config.sistemaUrl ? `<a data-acao="sistema">Gestão Suporte</a>` : ""}<a data-acao="verificar">Verificar agora</a><a data-acao="conta">Configurações</a></span></div>
    </div>`;
}

function avisoHtml({ uid, a, nova }) {
  const i = a.item;
  let corpo;
  if (a.tipo === "resumo" && a.porTecnico) {
    corpo = `<b>${esc(a.texto)}</b>` + equipeHtml(a.porTecnico);
  } else if (a.tipo === "resumo") {
    const hoje = hojeChave();
    corpo = `<b>${esc(a.texto)}</b>` + (a.lista || []).map((x) => {
      const atr = x.data && x.data < hoje;
      return `<div class="it ${atr ? "atr" : ""}" style="padding:4px 0"><div class="q">${atr ? dataCurta(x.data) : x.horario || "hoje"}</div>
        <div><span class="cli">${esc(x.cliente)}</span><div class="des">${esc(x.descricao)}</div></div></div>`;
    }).join("");
  } else {
    const tec = a.mostrarTecnico && i && i.tecnico ? " · " + esc(i.tecnico) : "";
    const texto = a.tipo === "lembrete" ? esc(a.texto) : (i ? esc(i.descricao) + " · " : "") + esc(a.texto);
    corpo = (i ? `<b>${esc(i.cliente)}</b>` : "") + texto + tec;
  }
  const sub = a.tipo === "resumo" ? a.titulo : `${a.titulo}${i ? " · " + (TIPOS[i.tipo] || "") : ""}`;
  return `
    <div class="cartao ${nova ? "entra" : ""}" data-uid="${uid}">
      <div class="cab ${a.tipo}">
        <div class="tit"><b>${ROTULOS[a.tipo] || "Aviso"}</b><small>${esc(sub)}</small></div>
        <button class="x" data-acao="fechar-aviso" data-uid="${uid}" title="Fechar">×</button>
      </div>
      <div class="corpo-aviso" data-acao="abrir-aviso" data-uid="${uid}">${corpo}</div>
      ${a.fixo ? "" : `<div class="barra" data-barra="${uid}"></div>`}
    </div>`;
}

// ⟳ verifica se há versão nova; destacado quando já existe uma esperando ("Depois").
function botaoAtualizacao() {
  const at = (est && est.atualizacao) || {};
  if (at.baixando) return `<span class="atualiz ativo girando" title="Baixando a versão ${esc(at.disponivel || "")}…">⟳</span>`;
  if (at.disponivel)
    return `<span class="atualiz ativo" data-acao="atualizacao" title="Versão ${esc(at.disponivel)} disponível (você está na ${esc(at.versao)}). Clique para atualizar.">⟳ Nova versão</span>`;
  return `<span class="engr atualiz ${at.verificando ? "girando" : ""}" data-acao="atualizacao" title="Verificar atualizações (versão ${esc(at.versao || "")})">⟳</span>`;
}

function pilulaHtml() {
  let dot = "off", txt = "Suporte · clique para entrar", badges = "";
  if (est && est.usuario) {
    const v = est.visao;
    if (est.situacao === "erro") { dot = ""; txt = "Suporte (reconectando…)"; }
    else { dot = "on"; txt = "Suporte · " + esc(est.usuario.nome || est.usuario.email); }
    if (v) {
      const pend = v.hoje.filter((i) => !i.finalizado).length;
      badges = `<span class="badge" title="Pendentes hoje">${pend} hoje</span>` +
        (v.atrasados.length ? `<span class="badge atr" title="Atrasados">${v.atrasados.length} atrasado${v.atrasados.length > 1 ? "s" : ""}</span>` : "");
    }
  }
  return `
    <div class="pilula" id="pilula" title="Clique para mostrar/ocultar a agenda · botão direito: opções">
      <span class="dot ${dot}"></span><span class="txt">${txt}</span>${badges}
      ${fila.length ? `<span class="badge" title="Avisos esperando">+${fila.length}</span>` : ""}
      ${botaoAtualizacao()}
      <span class="engr" data-acao="conta" title="Configurações">⚙</span>
      <span class="engr" data-acao="minimizar" title="Minimizar para a bandeja (perto do relógio)">–</span>
    </div>`;
}

function desenhar() {
  const lista = document.getElementById("lista");
  const rolagem = lista ? lista.scrollTop : 0;
  let html = avisos.map(avisoHtml).join("");
  if (aberto && est && est.usuario) html += agendaHtml();
  html += pilulaHtml();
  raiz.innerHTML = html;
  const nova = document.getElementById("lista");
  if (nova) nova.scrollTop = rolagem;
  animarAgenda = false;
  for (const c of avisos) {
    if (c.nova && !c.a.fixo) iniciarBarra(c);
    c.nova = false;
  }
  // barras de quem já estava na tela continuam de onde pararam
  for (const c of avisos) if (!c.a.fixo && c.fim) retomarBarra(c);
}

// ── tempo dos avisos ────────────────────────────────────────────────────────
function iniciarBarra(c, ms = DURACAO_MS) {
  clearTimeout(c.timer);
  c.fim = Date.now() + ms;
  c.timer = setTimeout(() => removerAviso(c.uid), ms);
  retomarBarra(c);
}
function retomarBarra(c) {
  const b = raiz.querySelector(`[data-barra="${c.uid}"]`);
  if (!b) return;
  const resta = Math.max(0, c.fim - Date.now());
  b.style.transition = "none";
  b.style.transform = `scaleX(${resta / DURACAO_MS})`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    b.style.transition = `transform ${resta}ms linear`;
    b.style.transform = "scaleX(0)";
  }));
}

function removerAviso(uid) {
  const c = avisos.find((x) => x.uid === uid);
  if (!c) return;
  clearTimeout(c.timer);
  const el = raiz.querySelector(`.cartao[data-uid="${uid}"]`);
  const tirar = () => {
    avisos = avisos.filter((x) => x.uid !== uid);
    puxarFila();
    desenhar();
  };
  if (el) { el.classList.add("sai"); setTimeout(tirar, 200); } else tirar();
}

function puxarFila() {
  while (fila.length && avisos.length < MAX_AVISOS) avisos.push({ uid: ++seq, a: fila.shift(), nova: true });
}

// ── eventos ─────────────────────────────────────────────────────────────────
raiz.addEventListener("click", (e) => {
  const alvo = e.target.closest("[data-acao]");
  const acao = alvo && alvo.dataset.acao;
  if (acao === "minimizar") return ponte.minimizar();
  if (acao === "conta") return ponte.abrirConta();
  if (acao === "atualizacao") return ponte.verificarAtualizacao();
  if (acao === "verificar") return ponte.verificar();
  if (acao === "sistema") return ponte.abrirSistema();
  if (acao === "fechar-agenda") { aberto = false; return desenhar(); }
  if (acao === "fechar-aviso") return removerAviso(Number(alvo.dataset.uid));
  if (acao === "abrir-aviso") {
    removerAviso(Number(alvo.dataset.uid));
    if (!aberto) { aberto = true; animarAgenda = true; }
    return;
  }
  if (e.target.closest("#pilula")) {
    if (!est || !est.usuario) return ponte.abrirConta();
    aberto = !aberto;
    animarAgenda = aberto;
    desenhar();
  }
});
raiz.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("#pilula")) return;
  e.preventDefault();
  ponte.menu();
});
// mouse em cima de um aviso: pausa o tempo dele
raiz.addEventListener("mouseover", (e) => {
  const el = e.target.closest(".cartao[data-uid]");
  const c = el && avisos.find((x) => x.uid === Number(el.dataset.uid));
  if (!c || c.a.fixo || c.pausado) return;
  c.pausado = true;
  clearTimeout(c.timer);
  c.fim = null;
  const b = raiz.querySelector(`[data-barra="${c.uid}"]`);
  if (b) { b.style.transition = "none"; b.style.transform = "scaleX(1)"; }
});
raiz.addEventListener("mouseout", (e) => {
  const el = e.target.closest(".cartao[data-uid]");
  if (!el || el.contains(e.relatedTarget)) return;
  const c = avisos.find((x) => x.uid === Number(el.dataset.uid));
  if (!c || !c.pausado) return;
  c.pausado = false;
  iniciarBarra(c, 8000);
});

function tocar() {
  try {
    const ctx = new AudioContext();
    [[880, 0], [1175, 0.14]].forEach(([f, t]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
    setTimeout(() => ctx.close(), 800);
  } catch { /* sem áudio */ }
}

ponte.aoEstado((d) => {
  est = d;
  if (!d.usuario) { aberto = false; avisos = []; fila = []; }
  desenhar();
});
ponte.aoAvisos(({ avisos: novos, som }) => {
  fila.push(...novos);
  puxarFila();
  desenhar();
  if (som && novos.length) tocar();
});
ponte.aoAbrir(() => { aberto = true; animarAgenda = true; desenhar(); });
ponte.estado().then((d) => { est = d; desenhar(); });
