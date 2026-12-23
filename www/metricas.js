// Zerbini Hub de TI — card "Métricas Marketplace"
// Carregado DEPOIS do app.js. Acrescenta ao Hub o card do dashboard de métricas
// (Shopee, TikTok, Mercado Livre...) e os itens críticos na lista "Precisa de você".
//
// Login próprio, igual ao dashboard: e-mail + senha + código do app autenticador.
// O Hub lembra a sessão por 7 dias; depois pede o código de novo.
// Os números vêm da ação "resumo" da API do dashboard (só totais e lojas com problema).
"use strict";
(function () {
  const MC = (window.HUB_CONFIG || {}).metricas;
  if (!MC || !MC.apiUrl) { console.warn("[hub-met] HUB_CONFIG.metricas.apiUrl não configurado"); return; }

  const API = MC.apiUrl.replace(/\/+$/, "");
  const DASH = (window.HUB_CONFIG.sistemas || {}).metricas || API.replace(/\/api\/data$/, "");
  const CHAVE = "hub_met_sessao", DIAS_SESSAO = 7;
  const M = { token: null, d: null, etapa: "login", email: lsGet("hub_met_email") || "", msg: "", erro: "", entrando: false, temp: null, factorId: null };
  window.HUB_MET = M; // para depuração no console

  // ---------- visual (cor do card, etiqueta e ícone) ----------
  document.head.insertAdjacentHTML("beforeend", `<style>
    .sc[data-s="metricas"] .stripe{background:#8b5cf6}
    .sc[data-s="metricas"] .sico{color:var(--violeta);background:var(--violeta-soft)}
    .tag.metricas{color:var(--violeta);background:var(--violeta-soft)}
  </style>`);
  document.body.insertAdjacentHTML("beforeend", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <symbol id="i-metricas" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></symbol></svg>`);

  // ---------- sessão guardada ----------
  function lerSessao() { try { const s = JSON.parse(lsGet(CHAVE) || "null"); return s && Date.now() - s.ts < DIAS_SESSAO * 864e5 ? s : null; } catch (e) { return null; } }
  function salvarSessao(rt, inicio) { lsSet(CHAVE, JSON.stringify({ rt, ts: inicio || (lerSessao() || {}).ts || Date.now() })); }
  function limparSessao() { try { localStorage.removeItem(CHAVE); } catch (e) { } M.token = null; M.d = null; M.etapa = "login"; }

  async function api(acao, metodo, corpo, token) {
    let r;
    try {
      r = await fetch(`${API}?action=${acao}`, {
        method: metodo || "GET",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    } catch (e) {
      console.error("[hub-met] sem resposta de", API, "— confira o endereço no config.js, a variável ALLOWED_ORIGIN na Vercel e o Console (F12).", e);
      throw new Error("Não foi possível falar com o dashboard de métricas. Veja o Console (F12) para o detalhe.");
    }
    let j = {}; try { j = await r.json(); } catch (e) { }
    if (!r.ok) { const e = new Error(j.error || "Erro " + r.status); e.status = r.status; throw e; }
    return j;
  }
  async function renovar() {
    const s = lerSessao(); if (!s) { limparSessao(); return false; }
    try { const j = await api("renovar", "POST", { refresh_token: s.rt }); M.token = j.token; salvarSessao(j.refresh_token); M.etapa = "ok"; return true; }
    catch (e) { limparSessao(); M.msg = "Sessão das métricas expirou. Conecte de novo."; return false; }
  }

  async function carregarMet() {
    if (!tem("metricas")) return;
    if (!M.token && !(await renovar())) return;
    try { M.d = await api("resumo", "GET", null, M.token); M.erro = ""; }
    catch (e) {
      if (e.status === 401 && (await renovar())) { try { M.d = await api("resumo", "GET", null, M.token); M.erro = ""; return; } catch (e2) { e = e2; } }
      if (e.status === 401) return;
      console.error("[hub-met]", e); M.erro = "Não foi possível ler as métricas agora.";
    }
  }

  async function loginMet(f) {
    const email = f.querySelector("[name=email]").value.trim().toLowerCase(), senha = f.querySelector("[name=senha]").value;
    M.email = email; lsSet("hub_met_email", email); M.entrando = true; M.msg = ""; render();
    try {
      const r = await api("login", "POST", { email, senha });
      if (r.mfa === "verify") { M.temp = r.tempToken; M.factorId = r.factorId; M.etapa = "totp"; }
      else { M.etapa = "login"; M.msg = "Ative a verificação em duas etapas no dashboard de métricas (primeiro login) e conecte de novo."; }
    } catch (e) { M.msg = e.message || "Não foi possível entrar."; }
    M.entrando = false; render();
    setTimeout(() => $("fMetCodigo") && $("fMetCodigo").focus(), 50);
  }
  async function totpMet(f) {
    const code = f.querySelector("[name=codigo]").value.replace(/\D/g, "");
    if (code.length !== 6) { M.msg = "Digite os 6 dígitos do app autenticador."; render(); return; }
    M.entrando = true; M.msg = ""; render();
    try {
      const r = await api("mfaVerify", "POST", { factorId: M.factorId, code, lembrar: true }, M.temp);
      M.token = r.token; M.temp = null; salvarSessao(r.refresh_token, Date.now()); M.etapa = "ok";
      await carregarMet();
    } catch (e) {
      M.msg = e.message || "Código incorreto.";
      if (/expirada|login novamente/i.test(M.msg)) { M.etapa = "login"; M.temp = null; }
    }
    M.entrando = false; render();
  }

  // ---------- card ----------
  const fData = iso => iso ? iso.split("-").reverse().slice(0, 2).join("/") : "—";
  function cardMet() {
    if (!tem("metricas")) return "";
    const cab = `<div class="stripe"></div>
      <div class="sch"><div class="sico">${ICON("metricas")}</div><div><b>Métricas Marketplace</b><small>reputação das lojas</small></div>
        <a class="open" href="${esc(DASH)}" target="_blank" rel="noopener">Abrir ${ICON("ext")}</a></div>`;
    const msg = M.msg ? `<div class="err">${esc(M.msg)}</div>` : "";
    if (M.etapa === "totp") return `<section class="card sc" data-s="metricas" aria-label="Métricas Marketplace">${cab}
      <form class="flog" id="fMetTotp"><p class="muted">Digite o código de 6 dígitos do app autenticador do <b>dashboard de métricas</b> para <b>${esc(M.email)}</b>.</p>
        <input id="fMetCodigo" name="codigo" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required aria-label="Código do app autenticador">
        ${msg}
        <button class="btn" ${M.entrando ? "disabled" : ""}>${M.entrando ? "Confirmando…" : "Confirmar código"}</button>
        <button type="button" class="linkbtn" data-act="msair">Usar outra conta</button></form></section>`;
    if (M.etapa !== "ok") return `<section class="card sc" data-s="metricas" aria-label="Métricas Marketplace">${cab}
      <form class="flog" id="fMet"><p class="muted">Mesmo login do dashboard de métricas, com app autenticador. Entre uma vez; o hub lembra por 7 dias.</p>
        <input name="email" type="email" autocomplete="username" placeholder="E-mail" required value="${esc(M.email)}" aria-label="E-mail do dashboard de métricas">
        <input name="senha" type="password" autocomplete="current-password" placeholder="Senha" required aria-label="Senha do dashboard de métricas">
        ${msg}
        <button class="btn" ${M.entrando ? "disabled" : ""}>${M.entrando ? "Entrando…" : "Conectar métricas"}</button></form></section>`;
    const d = M.d;
    if (!d) return `<section class="card sc" data-s="metricas">${cab}
      <div class="foot">${M.erro ? esc(M.erro) + ` <button class="linkbtn" style="font-size:12px;float:right" data-act="msair">Desconectar</button>` : "Carregando…"}</div></section>`;
    const mps = Object.entries(d.marketplaces || {}).map(([mp, x]) => met(`${mp} fora da meta`, x.fora, DASH, "warn"));
    return cardSistema("metricas", "Métricas Marketplace", "reputação das lojas", "metricas", d.lojasForaMeta, "lojas fora da meta", [
      met("Penalidades pendentes", d.penalidadesPendentes, DASH, "bad"),
      met("Lojas sem coleta hoje", d.semColetaHoje, DASH, "warn"),
      met("Lojas com métrica sem dado", d.lojasSemDado, DASH, "warn"),
      ...mps,
    ], "", `Última coleta: <b>${esc(fData(d.ultimaColeta))}</b> · ${num(d.lojasMonitoradas)} lojas <button class="linkbtn" style="font-size:12px;float:right" data-act="msair">Desconectar</button>`);
  }

  // ---------- itens para "Precisa de você" ----------
  const fmtMeta = f => `${f.metrica} ${f.valor} (meta ${f.tipo}${f.meta})`;
  function itensMet() {
    const d = M.d; if (!d || !tem("metricas")) return [];
    const it = (d.itens || []).map(r => ({
      s: "metricas", t: `${r.loja} · ${r.marketplace}`,
      m: [r.penalidade && "Penalidade: " + r.penalidade, ...r.fora.map(fmtMeta),
          (r.semDado || []).length && "Sem dado: " + r.semDado.join(", ")].filter(Boolean).join(" · "),
      w: r.penalidade ? "Penalidade pendente" : r.fora.length ? plural(r.fora.length, "métrica fora", "métricas fora") : "Sem dado",
      cls: r.penalidade ? "bad" : "warn", peso: r.penalidade ? 1 : 2, href: DASH,
    }));
    // a coleta roda de manhã: só avisa de loja sem dados depois das 11h
    if (num(d.semColetaHoje) && new Date().getHours() >= 11) {
      const nomes = (d.semColetaLista || []).slice(0, 6).map(x => `${x.loja} (${x.marketplace})`).join(", ");
      it.push({ s: "metricas", t: "Coleta de métricas incompleta hoje", m: nomes + (d.semColetaHoje > 6 ? "…" : ""), w: plural(num(d.semColetaHoje), "loja sem dados", "lojas sem dados"), cls: "warn", peso: 2, href: DASH });
    }
    return it;
  }

  // ---------- encaixe no app.js ----------
  const _cardsHTML = window.cardsHTML;
  window.cardsHTML = function (d) {
    const h = _cardsHTML(d); const i = h.lastIndexOf("</div>");
    return h.slice(0, i) + cardMet() + h.slice(i);
  };
  const _atencao = window.atencao;
  window.atencao = function (d) { return _atencao(d).concat(itensMet()).sort((a, b) => a.peso - b.peso); };
  const _atencaoHTML = window.atencaoHTML;
  window.atencaoHTML = function (d) {
    let h = _atencaoHTML(d).replace(/<span class="tag metricas">[^<]*<\/span>/g, '<span class="tag metricas">Métricas</span>');
    if (M.d && tem("metricas")) {
      const n = itensMet().length, on = S.filtro === "metricas";
      const chip = `<button class="chip ${on ? "on" : ""}" data-act="filtro" data-v="metricas" aria-pressed="${on}">Métricas ${n}</button>`;
      h = h.replace(/(<div class="filt">[\s\S]*?)(<\/div>)/, `$1${chip}$2`);
    }
    return h;
  };
  const _resumoFrase = window.resumoFrase;
  window.resumoFrase = function (d) {
    const base = _resumoFrase(d); const d2 = M.d; if (!d2 || !tem("metricas")) return base;
    const p = [];
    if (num(d2.lojasForaMeta)) p.push(`<b>${plural(num(d2.lojasForaMeta), "loja", "lojas")}</b> de marketplace fora da meta`);
    if (num(d2.penalidadesPendentes)) p.push(`<b>${plural(num(d2.penalidadesPendentes), "penalidade pendente", "penalidades pendentes")}</b>`);
    if (!p.length) return base;
    if (/^Nada urgente/.test(base)) return (p.length > 1 ? p.slice(0, -1).join(", ") + " e " + p[p.length - 1] : p[0]) + ".";
    return base.replace(/\.$/, "") + ", " + p.join(", ") + ".";
  };
  const _carregar = window.carregar;
  window.carregar = async function (silencioso) {
    await Promise.all([_carregar(silencioso), carregarMet()]);
    render();
  };
  // mantém o que estava sendo digitado no card ao redesenhar (o hub atualiza sozinho)
  const _render = window.render;
  window.render = function () {
    const ae = document.activeElement;
    const foco = ae && ae.tagName === "INPUT" && ae.name && ae.closest("#fMet,#fMetTotp") ? ae.name : null;
    const guard = {}; document.querySelectorAll("#fMet input,#fMetTotp input").forEach(i => { if (i.name) guard[i.name] = i.value; });
    _render();
    document.querySelectorAll("#fMet input,#fMetTotp input").forEach(i => { if (guard[i.name] && i.name !== "email") i.value = guard[i.name]; });
    if (foco) { const el = document.querySelector(`#fMet [name="${foco}"],#fMetTotp [name="${foco}"]`); if (el) el.focus(); }
  };

  document.addEventListener("submit", e => {
    if (e.target.id === "fMet") { e.preventDefault(); loginMet(e.target); }
    if (e.target.id === "fMetTotp") { e.preventDefault(); totpMet(e.target); }
  });
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    if (el.dataset.act === "msair") { limparSessao(); M.msg = ""; M.erro = ""; render(); }
    if (el.dataset.act === "sair") limparSessao();   // sair do Hub também desconecta as métricas
  });

  // sessão guardada: já carrega o card
  if (lerSessao()) { M.etapa = "ok"; carregarMet().then(() => { if (S.user) render(); }); }
})();
