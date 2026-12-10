// Agente Suporte: pílula no canto da tela (igual ao Assistente de Vendas) que consulta o Supabase
// do Gestão Suporte e avisa o técnico (novos registros, reagendamentos, lembretes e resumo do dia).
// Somente leitura. Sem IA.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, safeStorage, shell, nativeImage, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { Supabase } = require("./src/supabase.cjs");
const av = require("./src/avisos.cjs");

const TESTE = process.env.SUPORTE_TESTE === "1" || process.env.SUPORTE_DEMO === "1";
const DEMO = process.env.SUPORTE_DEMO === "1";
const CAPTURA = process.env.SUPORTE_CAPTURA || ""; // caminho .png: captura a pílula/cartões e sai

if (TESTE) app.setPath("userData", path.join(os.tmpdir(), "agente-suporte-teste"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.setAppUserModelId("br.com.acesse.agente-suporte");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required"); // som dos avisos sem clique

const DADOS = app.getPath("userData");
const ARQ_CONFIG = path.join(DADOS, "config.json");
const ARQ_SESSAO = path.join(DADOS, "sessao.dat");
const ICONE = path.join(__dirname, "ui", "icone.png");
const LARGURA = 380;
const MARGEM = 12;

const PADRAO = {
  intervaloSeg: 60,
  antecedenciaMin: 15,
  horaResumo: "08:00",
  escopo: "auto", // admin: auto | meus | todos
  avisarNovos: true,
  avisarReagendados: true,
  som: true,
  iniciarComWindows: true,
  sistemaUrl: "",
};

// ── arquivos ────────────────────────────────────────────────────────────────
function lerJson(arq, padrao) {
  try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch { return padrao; }
}
function gravarJson(arq, obj) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, JSON.stringify(obj, null, 2));
}
// Endereço e chave pública do Supabase vêm de app-config.json (embutido) e podem ser trocados no config.json do usuário.
const appConfig = lerJson(path.join(__dirname, "app-config.json"), {});
let config = { ...PADRAO, ...appConfig, ...lerJson(ARQ_CONFIG, {}) };

function gravarConfig(parcial) {
  const permitido = Object.keys(PADRAO);
  for (const k of permitido) if (k in parcial) config[k] = parcial[k];
  const salvo = lerJson(ARQ_CONFIG, {});
  for (const k of permitido) salvo[k] = config[k];
  gravarJson(ARQ_CONFIG, salvo);
}

function salvarSessao(s) {
  if (DEMO) return;
  if (!s) { try { fs.unlinkSync(ARQ_SESSAO); } catch {} return; }
  const json = JSON.stringify(s);
  const dados = safeStorage.isEncryptionAvailable()
    ? Buffer.concat([Buffer.from("E1"), safeStorage.encryptString(json)])
    : Buffer.from("P1" + json);
  fs.mkdirSync(DADOS, { recursive: true });
  fs.writeFileSync(ARQ_SESSAO, dados);
}
function lerSessao() {
  try {
    const b = fs.readFileSync(ARQ_SESSAO);
    const tipo = b.subarray(0, 2).toString();
    if (tipo === "E1") return JSON.parse(safeStorage.decryptString(b.subarray(2)));
    if (tipo === "P1") return JSON.parse(b.subarray(2).toString());
  } catch {}
  return null;
}
const arqEstado = (uid) => path.join(DADOS, `estado-${uid}.json`);

// ── estado em memória ───────────────────────────────────────────────────────
let sb = null;
let usuario = null; // { id, email, nome, papel, tecnico, vinculadoPorEmail }
let ultimo = { situacao: "desconectado", mensagem: "", visao: null, atualizadoEm: null, escopo: "", totalItens: 0 };
let timer = null;
let ciclando = false;
let tray = null;
let janela = null; // pílula + cartões (sempre por cima)
let janelaConta = null; // login e configurações
let oculto = false; // minimizado para a bandeja
let avisouBandeja = false;
let saindo = false;
let pilulaPronta = false;
let avisosPendentes = []; // chegaram antes da pílula carregar

function estadoPublico() {
  return {
    ...ultimo, usuario, config: { ...config, anonKey: undefined }, demo: DEMO, oculto,
    atualizacao: { versao: app.getVersion(), disponivel: versaoDisponivel, baixando: atualizacaoBaixando, verificando: verificandoAtualizacao },
  };
}
function enviarEstado() {
  const dados = estadoPublico();
  for (const w of [janela, janelaConta]) if (w && !w.isDestroyed()) w.webContents.send("estado", dados);
  atualizarBandeja();
}

// ── janela da pílula ────────────────────────────────────────────────────────
function posicionar(altura) {
  if (!janela || janela.isDestroyed()) return;
  const area = screen.getPrimaryDisplay().workArea;
  const h = Math.max(40, Math.min(Math.ceil(altura), area.height - 2 * MARGEM));
  janela.setBounds({ x: area.x + area.width - LARGURA - MARGEM, y: area.y + area.height - h - MARGEM, width: LARGURA, height: h });
}

function criarJanela() {
  janela = new BrowserWindow({
    width: LARGURA,
    height: 56,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // não tira o foco do que o técnico está fazendo
    hasShadow: false,
    show: false,
    icon: ICONE,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  janela.setAlwaysOnTop(true, "screen-saver");
  janela.setVisibleOnAllWorkspaces(true);
  // A janela é transparente e mais larga que a pílula: por padrão os cliques "atravessam" para o
  // programa de baixo. A pílula avisa (overlay:mouse) quando o mouse está sobre a pílula ou um cartão.
  janela.setIgnoreMouseEvents(true, { forward: true });
  janela.loadFile(path.join(__dirname, "ui", "overlay.html"));
  janela.once("ready-to-show", () => {
    posicionar(56);
    if (!oculto) janela.showInactive();
  });
  pilulaPronta = false;
  janela.webContents.on("did-finish-load", () => {
    pilulaPronta = true;
    enviarEstado();
    if (avisosPendentes.length) janela.webContents.send("avisos:novos", { avisos: avisosPendentes.splice(0), som: config.som && !oculto });
  });
  janela.on("closed", () => { janela = null; pilulaPronta = false; });
  if (TESTE) janela.webContents.on("console-message", (e) => console.log("[pílula]", e.message || ""));
  // Reforça o "sempre por cima" caso outro programa tente se colocar na frente.
  setInterval(() => janela && !janela.isDestroyed() && janela.isVisible() && janela.moveTop(), 5000);
}

function mostrar() {
  oculto = false;
  if (janela && !janela.isDestroyed()) janela.showInactive();
  else criarJanela();
  enviarEstado();
}

function minimizar() {
  if (!janela) return;
  oculto = true;
  janela.hide();
  enviarEstado();
  if (!avisouBandeja && tray) {
    avisouBandeja = true;
    tray.displayBalloon({
      iconType: "info",
      title: "Agente Suporte",
      content: "O agente continua funcionando aqui. Clique no ícone para mostrar de novo.",
    });
  }
}
const alternar = () => (oculto || !janela ? mostrar() : minimizar());

function mostrarAvisos(lista) {
  if (!lista.length) return;
  if (janela && !janela.isDestroyed() && pilulaPronta) janela.webContents.send("avisos:novos", { avisos: lista, som: config.som && !oculto });
  else avisosPendentes.push(...lista);
  // minimizado: o Windows mostra o aviso perto do relógio (clique abre)
  if (oculto && tray) {
    const a = lista[0];
    const extra = lista.length > 1 ? ` (+${lista.length - 1})` : "";
    const texto = a.item ? `${a.item.cliente} · ${a.tipo === "lembrete" ? a.texto : a.item.descricao}` : a.texto;
    tray.displayBalloon({ iconType: "info", title: a.titulo + extra, content: String(texto || "").slice(0, 200) });
  }
}

// ── janela de login / configurações ─────────────────────────────────────────
function abrirConta() {
  if (janelaConta && !janelaConta.isDestroyed()) {
    janelaConta.show();
    janelaConta.focus();
    return janelaConta;
  }
  janelaConta = new BrowserWindow({
    width: 440,
    height: 600,
    minWidth: 380,
    minHeight: 460,
    title: "Agente Suporte",
    icon: ICONE,
    autoHideMenuBar: true,
    minimizable: false,
    show: false,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
  });
  janelaConta.loadFile(path.join(__dirname, "ui", "principal.html"));
  janelaConta.once("ready-to-show", () => janelaConta.show());
  janelaConta.on("closed", () => (janelaConta = null));
  return janelaConta;
}
function fecharConta() {
  if (janelaConta && !janelaConta.isDestroyed()) janelaConta.close();
}

// ── bandeja ─────────────────────────────────────────────────────────────────
function atualizarBandeja() {
  if (!tray) return;
  let dica = "Agente Suporte";
  if (!usuario) dica += " · clique para entrar";
  else if (ultimo.situacao === "erro") dica += " · sem conexão";
  else if (ultimo.visao) {
    const pend = ultimo.visao.hoje.filter((i) => !i.finalizado).length;
    dica += ` · ${pend} hoje · ${ultimo.visao.atrasados.length} atrasado(s)`;
  }
  if (oculto) dica += " · minimizado";
  tray.setToolTip(dica.slice(0, 127));
}

function montarMenu() {
  return Menu.buildFromTemplate([
    oculto || !janela ? { label: "Mostrar agente", click: mostrar } : { label: "Minimizar para a bandeja", click: minimizar },
    { type: "separator" },
    ...(usuario
      ? [
          { label: `${usuario.nome || usuario.email}`, enabled: false },
          { label: "Verificar agora", click: () => ciclo() },
          { label: "Configurações…", click: abrirConta },
        ]
      : [{ label: "Entrar…", click: abrirConta }]),
    ...(config.sistemaUrl ? [{ label: "Abrir Gestão Suporte", click: () => shell.openExternal(config.sistemaUrl) }] : []),
    { type: "separator" },
    {
      label: "Som nos avisos",
      type: "checkbox",
      checked: !!config.som,
      click: (item) => { gravarConfig({ som: item.checked }); enviarEstado(); },
    },
    {
      label: "Iniciar com o Windows",
      type: "checkbox",
      checked: !!config.iniciarComWindows,
      click: (item) => { gravarConfig({ iniciarComWindows: item.checked }); aplicarInicioComWindows(); },
    },
    ...(usuario ? [{ type: "separator" }, { label: `Sair da conta (${usuario.email})`, click: () => sairDaConta() }] : []),
    { type: "separator" },
    { label: `Verificar atualizações (versão ${app.getVersion()})`, click: () => verificarAtualizacao(true) },
    { label: "Encerrar agente", click: () => { saindo = true; app.quit(); } },
  ]);
}

// ── atualização automática (GitHub Releases) ────────────────────────────────
// Procura versão nova ao abrir e a cada 4 h. Se achar, pergunta ao técnico; só baixa e instala se ele aceitar.
const INTERVALO_ATUALIZACAO_MS = 4 * 60 * 60 * 1000;
let atualizador = null;
let perguntandoAtualizacao = false;
let atualizacaoBaixando = false;
let verificandoAtualizacao = false;
let versaoDisponivel = DEMO ? process.env.SUPORTE_DEMO_VERSAO || null : null; // versão nova encontrada (o técnico pode ter escolhido "Depois")

function iniciarAtualizador() {
  if (!app.isPackaged || TESTE) return; // em desenvolvimento não há o que atualizar
  try {
    ({ autoUpdater: atualizador } = require("electron-updater"));
  } catch (e) {
    console.error("[atualização] electron-updater indisponível:", e.message);
    return;
  }
  atualizador.autoDownload = false;
  atualizador.autoInstallOnAppQuit = false;

  atualizador.on("update-available", (info) => {
    versaoDisponivel = info.version;
    enviarEstado();
    perguntarAtualizacao(info);
  });
  atualizador.on("update-not-available", () => {
    versaoDisponivel = null;
    enviarEstado();
  });
  atualizador.on("update-downloaded", () => {
    saindo = true;
    atualizador.quitAndInstall(true, true); // instala sem assistente e abre o agente de novo
  });
  atualizador.on("error", (e) => {
    console.error("[atualização]", e && e.message);
    if (atualizacaoBaixando) {
      atualizacaoBaixando = false;
      enviarEstado();
      tray && tray.displayBalloon({ iconType: "error", title: "Agente Suporte", content: "Não foi possível baixar a atualização. Tentarei de novo mais tarde." });
    }
  });

  setTimeout(() => verificarAtualizacao(false), 15000);
  setInterval(() => verificarAtualizacao(false), INTERVALO_ATUALIZACAO_MS);
}

async function verificarAtualizacao(manual) {
  if (!atualizador) {
    if (manual) dialog.showMessageBox({ type: "info", title: "Agente Suporte", message: "A atualização automática só funciona no agente instalado." });
    return;
  }
  if (perguntandoAtualizacao || atualizacaoBaixando || verificandoAtualizacao) return;
  verificandoAtualizacao = true;
  enviarEstado();
  try {
    const r = await atualizador.checkForUpdates();
    const temNova = r && r.isUpdateAvailable !== false && r.updateInfo && r.updateInfo.version !== app.getVersion();
    if (manual && !temNova) {
      dialog.showMessageBox({ type: "info", title: "Agente Suporte", message: `Você já está na versão mais recente (${app.getVersion()}).` });
    }
  } catch (e) {
    if (manual) dialog.showMessageBox({ type: "warning", title: "Agente Suporte", message: "Não foi possível verificar atualizações.", detail: e.message });
  } finally {
    verificandoAtualizacao = false;
    enviarEstado();
  }
}

async function perguntarAtualizacao(info) {
  if (perguntandoAtualizacao || atualizacaoBaixando) return;
  perguntandoAtualizacao = true;
  try {
    const { response } = await dialog.showMessageBox({
      type: "question",
      title: "Agente Suporte",
      message: `Nova versão do Agente Suporte disponível (${info.version}).`,
      detail: `Você está na versão ${app.getVersion()}. Deseja atualizar agora? O agente será fechado e aberto de novo em alguns segundos.`,
      buttons: ["Atualizar agora", "Depois"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response !== 0) return; // pergunta de novo na próxima verificação
    atualizacaoBaixando = true;
    enviarEstado();
    tray && tray.displayBalloon({ iconType: "info", title: "Agente Suporte", content: `Baixando a versão ${info.version}… O agente reinicia sozinho ao terminar.` });
    await atualizador.downloadUpdate();
  } catch (e) {
    console.error("[atualização]", e.message);
  } finally {
    perguntandoAtualizacao = false;
  }
}

// ── sessão ──────────────────────────────────────────────────────────────────
function novoCliente() {
  if (DEMO) return require("./src/demo.cjs").clienteDemo();
  if (!config.supabaseUrl || !config.anonKey) throw new Error("Endereço do Supabase não configurado (app-config.json).");
  return new Supabase({ url: config.supabaseUrl, anonKey: config.anonKey, aoMudarSessao: salvarSessao });
}

async function carregarUsuario() {
  const uid = sb.sessao.user.id;
  const [perfis, tecnicos] = await Promise.all([
    sb.select("perfis", "select=nome,email,papel,ativo&id=eq." + encodeURIComponent(uid)),
    sb.select("tecnicos", "select=nome,email"),
  ]);
  const perfil = perfis && perfis[0];
  if (!perfil) throw Object.assign(new Error("Seu usuário não tem perfil no Gestão Suporte."), { sessaoInvalida: true });
  if (perfil.ativo === false) throw Object.assign(new Error("Seu usuário está inativo no Gestão Suporte."), { sessaoInvalida: true });
  const email = av.normalizar(perfil.email || sb.sessao.user.email);
  const tec = email && (tecnicos || []).find((t) => t.nome && av.normalizar(t.email) === email);
  usuario = {
    id: uid,
    email: sb.sessao.user.email || perfil.email,
    nome: perfil.nome || "",
    papel: perfil.papel || "consulta",
    tecnico: tec ? tec.nome : perfil.nome || "",
    vinculadoPorEmail: !!tec,
  };
}

async function entrar(email, senha) {
  sb = novoCliente();
  await sb.entrar(email, senha);
  try {
    await carregarUsuario();
  } catch (e) {
    await sb.sair();
    salvarSessao(null);
    usuario = null;
    throw e;
  }
  iniciarCiclo();
}

async function sairDaConta(mensagem = "") {
  clearTimeout(timer);
  if (sb) await sb.sair();
  salvarSessao(null);
  sb = null;
  usuario = null;
  ultimo = { situacao: "desconectado", mensagem, visao: null, atualizadoEm: null, escopo: "", totalItens: 0 };
  enviarEstado();
  if (mensagem) abrirConta();
}

// ── ciclo de consulta ───────────────────────────────────────────────────────
async function selectOpcional(tabela, query) {
  try {
    return await sb.select(tabela, query);
  } catch (e) {
    if (e.status === 404 || e.status === 403 || e.codigo === "42501") return []; // tabela ausente ou sem permissão para o papel
    throw e;
  }
}

function iniciarCiclo() {
  clearTimeout(timer);
  ciclo();
}

async function ciclo() {
  if (!sb || !usuario || ciclando) return;
  ciclando = true;
  clearTimeout(timer);
  try {
    await carregarUsuario(); // pega inativação, troca de papel e vínculo com técnico
    const [procedimentos, sped, atualizacoes] = await Promise.all([
      selectOpcional("procedimentos", "select=id,cliente,tipo,status,tecnico,data_agendamento,horario"),
      selectOpcional("sped_corrections", "select=id,cliente,tipo,competencia,status,tecnico,data_agendamento,horario_agendamento"),
      selectOpcional("atualizacoes", "select=id,tipo,cliente,tecnico,data_prevista,versao,realizada&realizada=is.false"),
    ]);
    let itens = av.montarItens({ procedimentos, sped, atualizacoes });

    // Mesmo critério do Gestão Suporte: técnico vê só o dele; admin escolhe.
    // Admin no automático: os dele, se tiver algum; senão, visão geral da equipe.
    let escopo = "meus";
    if (usuario.papel === "admin") {
      if (config.escopo === "auto") escopo = av.filtrarPorTecnico(itens, usuario.tecnico).length ? "meus" : "todos";
      else escopo = config.escopo === "todos" ? "todos" : "meus";
    }
    if (escopo === "meus") itens = av.filtrarPorTecnico(itens, usuario.tecnico);
    const geral = escopo === "todos";

    const arq = arqEstado(usuario.id);
    const agora = new Date();
    let salvo = lerJson(arq, {});
    // Trocou de escopo (meus ↔ todos): só memoriza de novo, para não avisar tudo como "novo".
    if (salvo.escopo && salvo.escopo !== escopo) salvo = { resumoDia: salvo.resumoDia, lembretes: salvo.lembretes };
    const { avisos, estado } = av.calcularAvisos(itens, salvo, agora, { ...config, geral });
    gravarJson(arq, { ...estado, escopo });
    if (geral) for (const a of avisos) if (a.item) a.mostrarTecnico = true;

    ultimo = {
      situacao: "ok",
      mensagem: "",
      visao: av.visaoDoDia(itens, agora),
      geral: geral ? av.visaoGeral(itens, agora) : null,
      atualizadoEm: agora.toISOString(),
      escopo,
      totalItens: itens.length,
    };
    enviarEstado();
    mostrarAvisos(avisos);
  } catch (e) {
    if (e.sessaoInvalida) {
      ciclando = false;
      await sairDaConta(e.message);
      return;
    }
    ultimo = { ...ultimo, situacao: "erro", mensagem: e.message };
    console.error("[ciclo]", e.message);
    enviarEstado();
  } finally {
    ciclando = false;
  }
  const seg = Math.max(20, Number(config.intervaloSeg) || 60);
  timer = setTimeout(ciclo, (ultimo.situacao === "erro" ? Math.min(seg, 30) : seg) * 1000);
}

// ── IPC ─────────────────────────────────────────────────────────────────────
ipcMain.handle("estado", () => estadoPublico());
ipcMain.handle("entrar", async (_e, { email, senha }) => {
  try {
    await entrar(String(email || "").trim(), String(senha || ""));
    fecharConta();
    mostrar();
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
});
ipcMain.handle("sair", () => sairDaConta());
ipcMain.handle("verificar", () => ciclo());
ipcMain.handle("salvar-config", (_e, novo) => {
  gravarConfig(novo || {});
  aplicarInicioComWindows();
  iniciarCiclo();
  return estadoPublico();
});
ipcMain.handle("abrir-sistema", () => config.sistemaUrl && shell.openExternal(config.sistemaUrl));
ipcMain.on("fechar-conta", fecharConta);
// pílula
ipcMain.on("overlay:altura", (_e, h) => posicionar(h));
ipcMain.on("overlay:mouse", (_e, sobre) => {
  if (janela && !janela.isDestroyed()) janela.setIgnoreMouseEvents(!sobre, { forward: true });
});
ipcMain.on("overlay:minimizar", minimizar);
ipcMain.on("overlay:menu", () => montarMenu().popup({ window: janela }));
ipcMain.on("overlay:conta", abrirConta);
ipcMain.on("overlay:atualizacao", () => verificarAtualizacao(true));

function aplicarInicioComWindows() {
  if (!app.isPackaged || TESTE) return;
  app.setLoginItemSettings({ openAtLogin: !!config.iniciarComWindows, name: "Agente Suporte" });
}

// ── início ──────────────────────────────────────────────────────────────────
app.on("second-instance", mostrar); // abriu o atalho de novo: mostra a pílula (se estava minimizada)
app.on("window-all-closed", (e) => e.preventDefault()); // continua na bandeja
app.on("before-quit", () => { saindo = true; });

app.whenReady().then(async () => {
  tray = new Tray(nativeImage.createFromPath(ICONE).resize({ width: 16, height: 16, quality: "best" }));
  tray.on("click", alternar);
  tray.on("right-click", () => tray.popUpContextMenu(montarMenu()));
  tray.on("balloon-click", mostrar);
  atualizarBandeja();
  aplicarInicioComWindows();
  criarJanela();
  iniciarAtualizador();

  if (DEMO) {
    sb = novoCliente();
    await sb.entrar("demo@exemplo", "demo");
    await carregarUsuario();
    iniciarCiclo();
  } else {
    const salva = lerSessao();
    if (salva) {
      try {
        sb = novoCliente();
        await sb.restaurar(salva);
        await carregarUsuario();
        iniciarCiclo();
      } catch (e) {
        if (e.sessaoInvalida) {
          salvarSessao(null);
          sb = null;
          usuario = null;
          ultimo.mensagem = e.message;
        } else {
          // sem rede: mantém a sessão e tenta de novo
          ultimo = { ...ultimo, situacao: "erro", mensagem: e.message };
          timer = setTimeout(async function retentar() {
            try { await sb.restaurar(salva); await carregarUsuario(); iniciarCiclo(); }
            catch (err) { if (err.sessaoInvalida) return sairDaConta(err.message); timer = setTimeout(retentar, 30000); }
          }, 30000);
        }
      }
    }
    if (!usuario && ultimo.situacao !== "erro") abrirConta();
  }
  enviarEstado();

  if (CAPTURA) capturarESair();
});

// Só para testes: captura a pílula/cartões (e a janela de conta, se aberta) e fecha.
async function capturarESair() {
  await new Promise((r) => setTimeout(r, Number(process.env.SUPORTE_CAPTURA_MS || 3500)));
  try {
    if (process.env.SUPORTE_CAPTURA_ABRIR === "1" && janela) {
      janela.webContents.send("overlay:abrir");
      await new Promise((r) => setTimeout(r, 800));
    }
    if (janela && !janela.isDestroyed()) fs.writeFileSync(CAPTURA, (await janela.webContents.capturePage()).toPNG());
    if (janelaConta && !janelaConta.isDestroyed()) {
      fs.writeFileSync(CAPTURA.replace(/\.png$/i, "") + "-conta.png", (await janelaConta.webContents.capturePage()).toPNG());
    }
    console.log("captura salva em", CAPTURA);
  } catch (e) {
    console.error("falha na captura:", e.message);
  }
  saindo = true;
  app.quit();
}
