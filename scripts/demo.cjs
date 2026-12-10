// Abre o agente em modo demonstração (dados falsos, sem Supabase, pasta de dados temporária).
const { spawn } = require("node:child_process");
const path = require("node:path");
const electron = require("electron");

require("node:fs").rmSync(path.join(require("node:os").tmpdir(), "agente-suporte-teste"), { recursive: true, force: true });
const env ={ ...process.env, SUPORTE_DEMO: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const p = spawn(electron, [path.join(__dirname, "..")], { env, stdio: "inherit" });
p.on("exit", (c) => process.exit(c ?? 0));
