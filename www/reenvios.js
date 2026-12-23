// Zerbini Hub de TI — card "Reenvios" (SAC)
// Carregado DEPOIS do app.js (e do metricas.js). Acrescenta ao Hub o card do Sistema de Reenvios
// e os reenvios parados na lista "Precisa de você".
//
// Login próprio, igual ao sistema de reenvios: e-mail + senha + código do app autenticador (2 fatores),
// no projeto Supabase do sistema de reenvios. O banco só libera os dados para sessões com 2 fatores (aal2).
// O Hub guarda a sessão à parte; "Desconectar" ou "Sair" encerram.
"use strict";
(function () {
  const RC = (window.HUB_CONFIG || {}).reenvios;
  if (!RC || !RC.supabaseUrl) { console.warn("[hub-reenv] HUB_CONFIG.reenvios não configurado"); return; }
  const SITE = (window.HUB_CONFIG.sistemas || {}).reenvios || "https://reenvios.grupozerbini.com.br";
  const sbR = supabase.createClient(RC.supabaseUrl, RC.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "hub-reenv-auth" } });
  const R = { user: null, d: null, email: lsGet("hub_reenv_email") || "", msg: "", erro: "", entrando: false, mfa: null };
  window.HUB_REENV = R; // para depuração no console

  const ETAPA = { sac: "SAC", financeiro: "Financeiro", faturamento: "Faturamento", logistica: "Logística", enviado: "Enviado", cancelado: "Cancelado" };
  const PARADO_AVISO = 2, PARADO_CRITICO = 5;   // dias na mesma etapa
  const comTempo = (p, ms = 20000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("tempo")), ms))]);
  const dinheiro = v => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  // ---------- visual (cor do card, etiqueta e ícone) ----------
  document.head.insertAdjacentHTML("beforeend", `<style>
    .sc[data-s="reenvios"] .stripe{background:#d99a06}
    .sc[data-s="reenvios"] .sico{color:var(--amar);background:var(--amar-soft)}
    .tag.reenvios{color:var(--amar);background:var(--amar-soft)}
  </style>`);
  document.body.insertAdjacentHTML("beforeend", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <symbol id="i-reenvios" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/><path d="M16 3.5l-2 3.5h4"/></symbol></svg>`);

  // ---------- dados ----------
  async function carregarReenv() {
    if (!R.user || R.mfa || !tem("reenvios")) return;
    try {
      const { data, error } = await comTempo(sbR.from("reenvios")
        .select("id,codigo,status,created_at,updated_at,num_venda,tipo_ocorrencia,canal_venda,total_reenvio,resolucao")
        .order("created_at", { ascending: false }));
      if (error) throw error;
      const mes = hojeISO().slice(0, 7);
      const lista = data || [];
      const abertos = lista.filter(r => !["enviado", "cancelado"].includes(r.status)).map(r => {
        const desde = r.updated_at || r.created_at;
        return { ...r, dias: Math.max(0, Math.floor((Date.now() - new Date(desde).getTime()) / 864e5)) };
      });
      const doMes = lista.filter(r => String(r.created_at).slice(0, 7) === mes && r.status !== "cancelado");
      R.d = {
        abertos,
        porEtapa: Object.fromEntries(["sac", "financeiro", "faturamento", "logistica"].map(k => [k, abertos.filter(r => r.status === k).length])),
        parados: abertos.filter(r => r.dias >= PARADO_AVISO),
        enviadosMes: lista.filter(r => r.status === "enviado" && String(r.updated_at || r.created_at).slice(0, 7) === mes).length,
        abertosMes: doMes.length,
        custoMes: doMes.reduce((t, r) => t + Number(r.total_reenvio || 0), 0),
      };
      R.erro = "";
    } catch (e) {
      console.error("[hub-reenv]", e);
      if (/JWT|token|401|refresh/i.test(String(e.message || e.code))) { await sbR.auth.signOut(); R.user = null; R.d = null; R.msg = "A sessão dos reenvios expirou. Conecte de novo."; }
      else R.erro = "Não foi possível ler os reenvios agora.";
    }
  }
  async function loginReenv(f) {
    const email = f.querySelector("[name=email]").value.trim().toLowerCase(), senha = f.querySelector("[name=senha]").value;
    R.email = email; lsSet("hub_reenv_email", email); R.entrando = true; R.msg = ""; render();
    try {
      const { data, error } = await comTempo(sbR.auth.signInWithPassword({ email, password: senha }));
      if (error) R.msg = /Invalid login/i.test(error.message) ? "E-mail ou senha incorretos. É o mesmo login do sistema de reenvios." : error.message;
      else { R.user = data.user; if (await precisa2FA()) { R.entrando = false; render(); return; } await carregarReenv(); }
    } catch (e) { R.msg = "O sistema de reenvios não respondeu. Tente de novo."; console.error("[hub-reenv]", e); }
    R.entrando = false; render();
  }

  // ---------- 2 fatores (app autenticador) ----------
  // Retorna true quando ainda falta o código (o card mostra o campo do código).
  async function precisa2FA() {
    const { data: nivel, error } = await sbR.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    if (nivel.currentLevel === "aal2") { R.mfa = null; return false; }
    const { data: fat } = await sbR.auth.mfa.listFactors();
    const totp = ((fat && fat.totp) || []).find(f => f.status === "verified");
    if (!totp) {   // nunca ativou: o cadastro do QR Code é feito no próprio sistema de reenvios
      await sbR.auth.signOut(); R.user = null; R.d = null; R.mfa = null;
      R.msg = "Ative a verificação em duas etapas entrando primeiro no sistema de reenvios (botão Abrir). Depois conecte aqui.";
      return true;
    }
    R.mfa = { fatorId: totp.id };
    return true;
  }
  async function verificarCodigo(f) {
    const campo = f.querySelector("[name=codigo]"), codigo = campo.value.replace(/\D/g, "");
    if (codigo.length !== 6) { R.msg = "Digite os 6 números do app autenticador."; render(); return; }
    R.entrando = true; R.msg = ""; render();
    try {
      const { error } = await comTempo(sbR.auth.mfa.challengeAndVerify({ factorId: R.mfa.fatorId, code: codigo }));
      if (error) R.msg = "Código inválido ou expirado. Use o código atual do app.";
      else { R.mfa = null; await carregarReenv(); }
    } catch (e) { R.msg = "O sistema de reenvios não respondeu. Tente de novo."; console.error("[hub-reenv]", e); }
    R.entrando = false; render();
  }

  // ---------- card ----------
  function cardReenv() {
    if (!tem("reenvios")) return "";
    const cab = `<div class="stripe"></div>
      <div class="sch"><div class="sico">${ICON("reenvios")}</div><div><b>Reenvios</b><small>reenvios.grupozerbini.com.br</small></div>
        <a class="open" href="${esc(SITE)}" target="_blank" rel="noopener">Abrir ${ICON("ext")}</a></div>`;
    const msg = R.msg ? `<div class="err">${esc(R.msg)}</div>` : "";
    if (!R.user) return `<section class="card sc" data-s="reenvios" aria-label="Reenvios">${cab}
      <form class="flog" id="fReenv"><p class="muted">Mesmo login do sistema de reenvios. Entre uma vez; o hub lembra.</p>
        <input name="email" type="email" autocomplete="username" placeholder="E-mail" required value="${esc(R.email)}" aria-label="E-mail do sistema de reenvios">
        <input name="senha" type="password" autocomplete="current-password" placeholder="Senha" required aria-label="Senha do sistema de reenvios">
        ${msg}
        <button class="btn" ${R.entrando ? "disabled" : ""}>${R.entrando ? "Entrando…" : "Conectar reenvios"}</button></form></section>`;
    if (R.mfa) return `<section class="card sc" data-s="reenvios" aria-label="Reenvios">${cab}
      <form class="flog" id="fReenv2fa"><p class="muted">Digite o código de 6 dígitos do app autenticador (Zerbini Reenvios).</p>
        <input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" required aria-label="Código do app autenticador" class="code">
        ${msg}
        <button class="btn" ${R.entrando ? "disabled" : ""}>${R.entrando ? "Verificando…" : "Verificar código"}</button>
        <button type="button" class="linkbtn" style="font-size:12px" data-act="rsair">Cancelar</button></form></section>`;
    const d = R.d;
    if (!d) return `<section class="card sc" data-s="reenvios">${cab}
      <div class="foot">${R.erro ? esc(R.erro) : "Carregando…"} <button class="linkbtn" style="font-size:12px;float:right" data-act="rsair">Desconectar</button></div></section>`;
    return cardSistema("reenvios", "Reenvios", "reenvios.grupozerbini.com.br", "reenvios", d.abertos.length, "reenvios em andamento", [
      met("Aguardando SAC", d.porEtapa.sac, SITE, "warn"),
      met("Aguardando Financeiro", d.porEtapa.financeiro, SITE, "warn"),
      met("Aguardando Faturamento", d.porEtapa.faturamento, SITE, "warn"),
      met("Aguardando Logística", d.porEtapa.logistica, SITE, "warn"),
      met(`Parados há ${PARADO_AVISO} dias ou mais`, d.parados.length, SITE, "bad"),
      met("Enviados no mês", d.enviadosMes, SITE, "ok"),
    ], "", `No mês: <b>${d.abertosMes}</b> solicitados · <b>${esc(dinheiro(d.custoMes))}</b> <button class="linkbtn" style="font-size:12px;float:right" data-act="rsair">Desconectar</button>`);
  }

  // ---------- itens para "Precisa de você" ----------
  function itensReenv() {
    const d = R.d; if (!d || !tem("reenvios")) return [];
    return d.parados.map(r => ({
      s: "reenvios", t: `${r.codigo || "Reenvio"}${r.num_venda ? " · venda " + r.num_venda : ""}`,
      m: [ETAPA[r.status] || r.status, r.tipo_ocorrencia, r.canal_venda, r.total_reenvio ? dinheiro(r.total_reenvio) : ""].filter(Boolean).join(" · "),
      w: `Em ${ETAPA[r.status] || r.status} há ${plural(r.dias, "dia", "dias")}`,
      cls: r.dias >= PARADO_CRITICO ? "bad" : "warn", peso: r.dias >= PARADO_CRITICO ? 1 : 2, href: SITE,
    }));
  }

  // ---------- encaixe no app.js ----------
  const _cardsHTML = window.cardsHTML;
  window.cardsHTML = function (d) {
    const h = _cardsHTML(d); const i = h.lastIndexOf("</div>");
    return h.slice(0, i) + cardReenv() + h.slice(i);
  };
  const _atencao = window.atencao;
  window.atencao = function (d) { return _atencao(d).concat(itensReenv()).sort((a, b) => a.peso - b.peso); };
  const _atencaoHTML = window.atencaoHTML;
  window.atencaoHTML = function (d) {
    let h = _atencaoHTML(d).replace(/<span class="tag reenvios">[^<]*<\/span>/g, '<span class="tag reenvios">Reenvios</span>');
    if (R.d && tem("reenvios")) {
      const n = itensReenv().length, on = S.filtro === "reenvios";
      const chip = `<button class="chip ${on ? "on" : ""}" data-act="filtro" data-v="reenvios" aria-pressed="${on}">Reenvios ${n}</button>`;
      h = h.replace(/(<div class="filt">[\s\S]*?)(<\/div>)/, `$1${chip}$2`);
    }
    return h;
  };
  const _resumoFrase = window.resumoFrase;
  window.resumoFrase = function (d) {
    const base = _resumoFrase(d); const d2 = R.d; if (!d2 || !tem("reenvios") || !d2.parados.length) return base;
    const p = `<b>${plural(d2.parados.length, "reenvio parado", "reenvios parados")}</b>`;
    if (/^Nada urgente/.test(base)) return p + ".";
    return base.replace(/\.$/, "") + ", " + p + ".";
  };
  const _carregar = window.carregar;
  window.carregar = async function (silencioso) {
    await Promise.all([_carregar(silencioso), carregarReenv()]);
    render();
  };
  // mantém o que estava sendo digitado no card ao redesenhar (o hub atualiza sozinho)
  const _render = window.render;
  window.render = function () {
    const ae = document.activeElement;
    const SEL = "#fReenv input, #fReenv2fa input";
    const foco = ae && ae.tagName === "INPUT" && ae.name && ae.closest("#fReenv, #fReenv2fa") ? ae.name : null;
    const guard = {}; document.querySelectorAll(SEL).forEach(i => { if (i.name) guard[i.name] = i.value; });
    _render();
    document.querySelectorAll(SEL).forEach(i => { if (guard[i.name] && i.name !== "email") i.value = guard[i.name]; });
    if (foco) { const el = document.querySelector(`#fReenv [name="${foco}"], #fReenv2fa [name="${foco}"]`); if (el) el.focus(); }
  };

  document.addEventListener("submit", e => {
    if (e.target.id === "fReenv") { e.preventDefault(); loginReenv(e.target); }
    if (e.target.id === "fReenv2fa") { e.preventDefault(); verificarCodigo(e.target); }
  });
  document.addEventListener("click", async e => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    if (el.dataset.act === "rsair" || el.dataset.act === "sair") {   // sair do Hub também desconecta os reenvios
      await sbR.auth.signOut(); R.user = null; R.d = null; R.msg = ""; R.erro = ""; R.mfa = null;
      if (el.dataset.act === "rsair") render();
    }
  });

  // sessão guardada: já carrega o card
  sbR.auth.getSession().then(({ data }) => {
    if (!data.session) return;
    R.user = data.session.user;
    precisa2FA()
      .then(falta => falta ? null : carregarReenv())
      .catch(e => console.error("[hub-reenv]", e))
      .then(() => { if (S.user) render(); });
  });
})();
