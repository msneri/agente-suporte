// Cliente mínimo do Supabase (Auth + PostgREST) via fetch, sem dependências.
// Só leitura: o agente nunca grava nas tabelas do Gestão Suporte.

class ErroSupabase extends Error {
  constructor(mensagem, { status = 0, sessaoInvalida = false, rede = false, codigo = "" } = {}) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
    this.sessaoInvalida = sessaoInvalida;
    this.rede = rede;
  }
}

class Supabase {
  /** @param {{url:string, anonKey:string, aoMudarSessao?:(s:any)=>void}} op */
  constructor({ url, anonKey, aoMudarSessao }) {
    this.url = String(url || "").replace(/\/+$/, "");
    this.anonKey = anonKey;
    this.aoMudarSessao = aoMudarSessao || (() => {});
    this.sessao = null; // { access_token, refresh_token, expires_at, user }
  }

  async #req(caminho, { method = "GET", corpo, token, timeoutMs = 20000 } = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    let r;
    try {
      r = await fetch(this.url + caminho, {
        method,
        signal: ctrl.signal,
        headers: {
          apikey: this.anonKey,
          Authorization: "Bearer " + (token || this.anonKey),
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
      });
    } catch (e) {
      throw new ErroSupabase("Sem conexão com o Supabase (" + (e.name === "AbortError" ? "tempo esgotado" : e.message) + ")", { rede: true });
    } finally {
      clearTimeout(t);
    }
    const texto = await r.text();
    let json = null;
    try { json = texto ? JSON.parse(texto) : null; } catch { /* corpo não-JSON */ }
    if (!r.ok) {
      const msg = (json && (json.error_description || json.msg || json.message || json.error)) || texto || "HTTP " + r.status;
      throw new ErroSupabase(String(msg), { status: r.status, codigo: (json && json.code) || "" });
    }
    return json;
  }

  #guardar(s) {
    this.sessao = {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
      user: s.user ? { id: s.user.id, email: s.user.email } : this.sessao && this.sessao.user,
    };
    this.aoMudarSessao(this.sessao);
    return this.sessao;
  }

  async entrar(email, senha) {
    try {
      const s = await this.#req("/auth/v1/token?grant_type=password", { method: "POST", corpo: { email, password: senha } });
      return this.#guardar(s);
    } catch (e) {
      if (e.status === 400) throw new ErroSupabase("E-mail ou senha inválidos.", { status: 400 });
      throw e;
    }
  }

  // Restaura a sessão salva. O refresh token do Supabase é rotativo: sempre salvar o novo.
  async restaurar(sessaoSalva) {
    this.sessao = sessaoSalva;
    await this.renovar();
    return this.sessao;
  }

  // Uma renovação por vez: o refresh token só vale uma vez, então chamadas paralelas esperam a mesma.
  renovar() {
    if (!this.renovando) this.renovando = this.#renovar().finally(() => { this.renovando = null; });
    return this.renovando;
  }

  async #renovar() {
    if (!this.sessao || !this.sessao.refresh_token) throw new ErroSupabase("Sem sessão.", { sessaoInvalida: true });
    try {
      const s = await this.#req("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        corpo: { refresh_token: this.sessao.refresh_token },
      });
      return this.#guardar(s);
    } catch (e) {
      if (e.status === 400 || e.status === 401) {
        throw new ErroSupabase("Sessão expirada. Entre novamente.", { status: e.status, sessaoInvalida: true });
      }
      throw e;
    }
  }

  async #token() {
    if (!this.sessao) throw new ErroSupabase("Sem sessão.", { sessaoInvalida: true });
    if (this.sessao.expires_at - 90 < Date.now() / 1000) await this.renovar();
    return this.sessao.access_token;
  }

  async select(tabela, query = "") {
    const caminho = "/rest/v1/" + tabela + (query ? "?" + query : "");
    try {
      return await this.#req(caminho, { token: await this.#token() });
    } catch (e) {
      if (e.status !== 401 || e.codigo === "42501") throw e; // 42501 = sem permissão (RLS), não é sessão vencida
      await this.renovar();
      return this.#req(caminho, { token: this.sessao.access_token });
    }
  }

  async sair() {
    if (this.sessao) {
      try { await this.#req("/auth/v1/logout", { method: "POST", token: this.sessao.access_token, timeoutMs: 5000 }); } catch { /* ignora */ }
    }
    this.sessao = null;
  }
}

module.exports = { Supabase, ErroSupabase };
