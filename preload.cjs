const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  estado: () => ipcRenderer.invoke("estado"),
  aoEstado: (cb) => ipcRenderer.on("estado", (_e, d) => cb(d)),
  // login e configurações
  entrar: (email, senha) => ipcRenderer.invoke("entrar", { email, senha }),
  sair: () => ipcRenderer.invoke("sair"),
  verificar: () => ipcRenderer.invoke("verificar"),
  salvarConfig: (cfg) => ipcRenderer.invoke("salvar-config", cfg),
  abrirSistema: () => ipcRenderer.invoke("abrir-sistema"),
  fecharConta: () => ipcRenderer.send("fechar-conta"),
  // pílula
  aoAvisos: (cb) => ipcRenderer.on("avisos:novos", (_e, d) => cb(d)),
  aoAbrir: (cb) => ipcRenderer.on("overlay:abrir", () => cb()),
  altura: (h) => ipcRenderer.send("overlay:altura", h),
  mouseSobre: (sobre) => ipcRenderer.send("overlay:mouse", !!sobre),
  minimizar: () => ipcRenderer.send("overlay:minimizar"),
  menu: () => ipcRenderer.send("overlay:menu"),
  abrirConta: () => ipcRenderer.send("overlay:conta"),
  verificarAtualizacao: () => ipcRenderer.send("overlay:atualizacao"),
});
