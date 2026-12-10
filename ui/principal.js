// Janela de conta: login (sem sessão) ou configurações (com sessão).
// A agenda e os avisos ficam na pílula (overlay.html).
const $ = (id) => document.getElementById(id);
let estado = null;
let editando = false; // não sobrescrever o formulário enquanto o usuário mexe

function mostrar(visao) {
  for (const v of ["vLogin", "vConfig"]) $(v).hidden = v !== visao;
}

function render(d) {
  estado = d;
  if (!d.usuario) {
    editando = false;
    mostrar("vLogin");
    $("erroLogin").textContent = d.mensagem || "";
    $("erroLogin").hidden = !d.mensagem;
    return;
  }
  if (editando) return;
  preencherConfig();
  mostrar("vConfig");
}

function preencherConfig() {
  const c = estado.config;
  const u = estado.usuario;
  $("cAntecedencia").value = c.antecedenciaMin;
  $("cHoraResumo").value = c.horaResumo || "";
  $("cEscopo").value = c.escopo || "auto";
  $("lEscopo").hidden = u.papel !== "admin";
  $("cIntervalo").value = c.intervaloSeg;
  $("cNovos").checked = c.avisarNovos !== false;
  $("cReagendados").checked = c.avisarReagendados !== false;
  $("cSom").checked = !!c.som;
  $("cWindows").checked = !!c.iniciarComWindows;
  $("cSistema").value = c.sistemaUrl || "";
  $("cfgUsuario").textContent = `${u.nome || ""} · ${u.email}` + (u.tecnico ? ` · técnico: ${u.tecnico}` : "");
}

$("formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("btEntrar").disabled = true;
  $("btEntrar").textContent = "Entrando…";
  $("erroLogin").hidden = true;
  const r = await window.api.entrar($("email").value, $("senha").value);
  $("btEntrar").disabled = false;
  $("btEntrar").textContent = "Entrar";
  if (!r.ok) {
    $("erroLogin").textContent = r.erro;
    $("erroLogin").hidden = false;
  } else {
    $("senha").value = ""; // a janela fecha e a pílula assume
  }
});
$("formConfig").addEventListener("input", () => { editando = true; });
$("btVoltar").addEventListener("click", () => window.api.fecharConta());
$("btSair").addEventListener("click", async () => {
  editando = false;
  await window.api.sair();
});
$("formConfig").addEventListener("submit", async (e) => {
  e.preventDefault();
  await window.api.salvarConfig({
    antecedenciaMin: Number($("cAntecedencia").value) || 0,
    horaResumo: $("cHoraResumo").value,
    escopo: $("cEscopo").value,
    intervaloSeg: Math.max(20, Number($("cIntervalo").value) || 60),
    avisarNovos: $("cNovos").checked,
    avisarReagendados: $("cReagendados").checked,
    som: $("cSom").checked,
    iniciarComWindows: $("cWindows").checked,
    sistemaUrl: $("cSistema").value.trim(),
  });
  editando = false;
  window.api.fecharConta();
});

window.api.aoEstado(render);
window.api.estado().then(render);
