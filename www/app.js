// Zerbini Hub de TI — Grupo Zerbini
// Painel único com o que precisa de atenção no Helpdesk, na Gestão de Ativos, nas Solicitações de Compra e em Fornecedores.
// Os números vêm da função hub_resumo() do banco, que respeita as regras de acesso de quem está logado.
"use strict";
const VERSAO = "1.6.0";
const CFG = window.HUB_CONFIG;
const URL_ = CFG.sistemas;
const sb = supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "hub-ti-auth" } });

// Fornecedores e Despesas de TI fica no projeto Supabase do Compras: login próprio
// (e-mail + senha + código do app autenticador), guardado à parte. Sem o código, o banco não mostra nada.
const FN = CFG.fornecedores;
const sbF = supabase.createClient(FN.supabaseUrl, FN.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "hub-gf-auth" } });
const F = { user: null, d: null, erro: "", msg: "", entrando: false, etapa: "login", factorId: null, email: lsGet("hub_forn_email") || "" };
const S = { user: null, d: null, erro: "", semAcesso: false, carregando: false, filtro: "tudo", ultima: null };
// Sistemas liberados para quem está logado (aba Permissões). Antes do resumo chegar ainda não se sabe, então não bloqueia.
const tem = k => !S.d || !S.d.sistemas || S.d.sistemas.includes(k);
const telaPermissoes = () => location.hash === "#permissoes" && !!(S.d && S.d.admin);
const L = { etapa: "email", email: lsGet("hub_email") || "", senha: false, msg: "" };

// ---------- utilidades ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const num = v => Number(v || 0);
const brl = v => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const cod = id => "#" + String(id).padStart(4, "0");
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const diasAte = d => Math.round((new Date(String(d).slice(0, 10) + "T12:00:00") - new Date(hojeISO() + "T12:00:00")) / 864e5);
const fDia = d => d ? String(d).slice(0, 10).split("-").reverse().slice(0, 2).join("/") : "";
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function tempo(ms) {   // duração legível: "3 h", "2 d"
  const m = Math.abs(ms) / 6e4; if (m < 60) return Math.max(1, Math.round(m)) + " min";
  const h = m / 60; if (h < 24) return Math.round(h) + " h"; return Math.round(h / 24) + " d";
}
function rel(iso) { return iso ? tempo(Date.now() - new Date(iso).getTime()) : ""; }
const link = {
  chamado: id => `${URL_.helpdesk}/chamado/${encodeURIComponent(id)}`,
  hd: p => `${URL_.helpdesk}/${p || ""}`,
  ativo: disp => `${URL_.ativos}/#${encodeURIComponent(disp)}`,
  onb: n => `${URL_.ativos}/#onb-${encodeURIComponent(n)}`,
  aprov: () => `${URL_.ativos}/#aprovacoes`,
  ga: () => `${URL_.ativos}/`,
  sol: id => `${URL_.compras}/#s/${encodeURIComponent(id)}`,
  fc: v => `${URL_.compras}/${v ? "#v/" + v : ""}`,
  fn: v => `${URL_.fornecedores}/${v ? "#" + v : ""}`,
};
const TIPO = { notebook: "Notebook", desktop: "Desktop", celular: "Celular", tablet: "Tablet", impressora: "Impressora", coletor: "Coletor", monitor: "Monitor", periferico: "Periférico", switch: "Switch", servidor: "Servidor", roteador: "Roteador", firewall: "Firewall", access_point: "Access point", nobreak: "Nobreak" };
const CAMPO = { garantia_ate: "Garantia", licenca_ate: "Licença", troca_bateria: "Troca de bateria" };
const HD_ST = { novo: "Novo", aberto: "Em atendimento", em_espera: "Aguardando colaborador", pausado: "Pausado" };
const FC_ST = { aguardando_aprovacao: "Aguardando aprovação", aprovada: "Aprovada", comprada: "Comprada", comprovante_enviado: "Comprovante a conferir" };
const OC_ST = { solicitada: "Aguardando aprovação", enviada: "Aguardando aprovação", aprovada: "Aprovada", comprada: "Comprada" };
const ONB_ST = { solicitado: "Solicitado", em_analise: "Em análise", aguardando_equipamentos: "Aguardando equipamentos", em_preparacao: "Em preparação", pronto: "Pronto para entrega" };
const GF_AL = { vencimento: "faturas", nao_recebida: "faturas", duplicada: "faturas", divergencia: "faturas", renovacao: "contratos", cancelamento: "contratos", licenca_ociosa: "licencas", licenca_revisao: "licencas" };
const GF_SEV = { baixa: "baixa", media: "média", alta: "alta", critica: "crítica" };

// tema: segue o sistema, com escolha guardada
(function () { const t = lsGet("hub_tema") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); document.documentElement.dataset.theme = t; })();

// ---------- login (mesmo acesso do Helpdesk) ----------
const LOGO = `<div class="logo"><img class="logo-light" src="img/logo-z-azul.png" alt=""><img class="logo-dark" src="img/logo-z-branco.png" alt=""></div>`;
const BT_TEMA = `<button type="button" class="ib" data-act="tema" title="Tema claro/escuro" aria-label="Alternar tema">${ICON("moon").replace('class="i"', 'class="i i-moon"')}${ICON("sun").replace('class="i"', 'class="i i-sun"')}</button>`;
// moldura da tela de entrada, igual à do Helpdesk: arte à esquerda, marca e cartão à direita
function molduraLogin(cartao) {
  return `<div class="gate"><div class="gside"><img src="img/parede-tech.svg" alt=""><div class="gcap"><span>TI · Grupo Zerbini</span><p>Tudo o que precisa de atenção nos sistemas de TI, em um só painel.</p></div></div>
    <div class="gform">${BT_TEMA}<div class="gbrand">${LOGO}<div><h1>Zerbini Hub de TI</h1><p>Painel dos sistemas do Grupo Zerbini</p></div></div>
    ${cartao}</div></div>`;
}
function gateHTML() {
  if (L.etapa === "codigo") return molduraLogin(`<form class="card" id="fCodigo">
    <h2>Digite o código</h2><p>Enviamos um código para <b>${esc(L.email)}</b>. Ele vale por alguns minutos.</p>
    <label class="fld"><span>Código do e-mail</span><input id="lCodigo" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></label>
    ${L.msg ? `<div class="err">${esc(L.msg)}</div>` : ""}
    <button class="btn">Entrar</button>
    <button type="button" class="linkbtn" data-act="lvoltar">Usar outro e-mail ou reenviar o código</button></form>`);
  return molduraLogin(`<form class="card" id="fEmail">
    <h2>Entrar</h2><p>Use seu e-mail corporativo. É o mesmo acesso do Helpdesk.</p>
    <label class="fld"><span>E-mail</span><input id="lEmail" type="email" autocomplete="email" placeholder="nome.sobrenome@grupozerbini.com.br" required value="${esc(L.email)}"></label>
    ${L.senha ? `<label class="fld"><span>Senha</span><input id="lSenha" type="password" autocomplete="current-password" required></label>` : ""}
    ${L.msg ? `<div class="err">${esc(L.msg)}</div>` : ""}
    <button class="btn">${L.senha ? "Entrar com senha" : "Receber código por e-mail"}</button>
    <button type="button" class="linkbtn" data-act="lsenha">${L.senha ? "Entrar com código por e-mail" : "Tenho senha cadastrada"}</button></form>`);
}
async function loginEmail(f) {
  const email = $("lEmail").value.trim().toLowerCase(), btn = f.querySelector(".btn"); L.email = email; lsSet("hub_email", email); L.msg = "";
  if (!/@grupozerbini\.com\.br$/i.test(email)) { L.msg = "Use seu e-mail @grupozerbini.com.br."; render(); return; }
  btn.disabled = true;
  if (L.senha) {
    const { error } = await sb.auth.signInWithPassword({ email, password: $("lSenha").value });
    if (error) { L.msg = /Invalid login/i.test(error.message) ? "E-mail ou senha incorretos." : error.message; btn.disabled = false; render(); }
    return;
  }
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) { L.msg = /rate|seconds/i.test(error.message) ? "Aguarde um minuto antes de pedir outro código." : /signups not allowed|not found/i.test(error.message) ? "Este e-mail ainda não tem acesso." : error.message; btn.disabled = false; render(); return; }
  L.etapa = "codigo"; render(); setTimeout(() => $("lCodigo") && $("lCodigo").focus(), 50);
}
async function loginCodigo(f) {
  const token = $("lCodigo").value.replace(/\D/g, ""), btn = f.querySelector(".btn"); btn.disabled = true; L.msg = "";
  const { error } = await sb.auth.verifyOtp({ email: L.email, token, type: "email" });
  if (error) { L.msg = "Código inválido ou vencido."; btn.disabled = false; render(); }
}

// ---------- dados ----------
async function carregar(silencioso) {
  if (S.carregando) return; S.carregando = true;
  const b = $("bRef"); if (b) b.classList.add("spin");
  try {
    const [{ data, error }] = await Promise.all([sb.rpc("hub_resumo"), carregarForn()]);
    if (error) { if (/Sem acesso/i.test(error.message)) { S.semAcesso = true; S.d = null; } else throw error; }
    else { S.d = { helpdesk: {}, tarefas: {}, ativos: {}, compras: {}, ...data }; S.semAcesso = false; S.erro = ""; S.ultima = Date.now(); }
  } catch (e) { console.error(e); S.erro = "Não foi possível atualizar agora. Tentando de novo em instantes."; if (!silencioso) setTimeout(() => carregar(true), 15000); }
  S.carregando = false; render();
}

// ---------- Fornecedores e Despesas de TI ----------
// Confere a sessão guardada: sem o código do autenticador (aal2) nos últimos 7 dias, pede o código de novo.
async function verificarForn() {
  console.info("[hub-forn] verificando sessão");
  const { data: { session } } = await sbF.auth.getSession();
  if (!session) { F.user = null; F.d = null; F.fc = null; F.etapa = "login"; return false; }
  F.email = session.user.email || F.email;
  const [{ data: aal }, { data: fl }] = await Promise.all([sbF.auth.mfa.getAuthenticatorAssuranceLevel(), sbF.auth.mfa.listFactors()]);
  const totp = ((fl && fl.totp) || []).filter(x => x.status === "verified");
  if (!totp.length) { await sbF.auth.signOut(); F.user = null; F.etapa = "login"; F.msg = "Configure o autenticador no sistema de Fornecedores (Primeiro acesso) e conecte de novo."; return false; }
  F.factorId = totp[0].id;
  if (!aal || aal.currentLevel !== "aal2") { F.user = null; F.etapa = "totp"; return false; }
  F.user = session.user; F.etapa = "ok"; return true;
}
async function carregarForn() {
  if (!F.user || !tem("fornecedores")) return;
  try {
    console.info("[hub-forn] lendo dados");
    const eu = await sbF.rpc("gf_eu"); if (eu.error) throw eu.error;
    console.info("[hub-forn] gf_eu", eu.data);
    if (!eu.data.mfa) { F.user = null; F.d = null; F.fc = null; F.etapa = "totp"; F.msg = "Por segurança, confirme o código do autenticador (vale por 7 dias)."; return; }
    if (!eu.data.papel) { F.d = null; F.fc = null; F.erro = "Sua conta não está na equipe do sistema de Fornecedores. Peça acesso ao administrador."; return; }
    const hoje = hojeISO(), mes = hoje.slice(0, 7) + "-01";
    const [fo, fa, fm, ct, al, ic, sv] = await Promise.all([
      sbF.from("gf_fornecedores").select("id,razao_social,nome_fantasia,ativo"),
      sbF.from("gf_faturas").select("id,fornecedor_id,competencia,numero_nf,valor,valor_previsto,vencimento,status,divergencia,duplicada_de").in("status", ["prevista", "recebida", "aprovada"]),
      sbF.from("gf_faturas").select("valor,valor_previsto,status").eq("competencia", mes).neq("status", "cancelada"),
      sbF.from("gf_contratos").select("id,fornecedor_id,objeto,valor,periodicidade,fim,status,renovacao_automatica,aviso_previo_dias").in("status", ["vigente", "em_renovacao"]),
      sbF.from("gf_alertas").select("id,tipo,nivel,titulo,detalhe,criado_em").is("resolvido_em", null).neq("nivel", "info").order("id", { ascending: false }),
      sbF.from("gf_incidentes").select("id,fornecedor_id,titulo,severidade,inicio,chamado,sla_violado").eq("status", "aberto"),
      sbF.from("gf_servicos").select("id,fornecedor_id,nome,criticidade,situacao").in("situacao", ["fora", "degradado"]),
    ]);
    const erro = fo.error || fa.error || fm.error || ct.error || al.error || ic.error || sv.error; if (erro) throw erro;
    const nome = Object.fromEntries((fo.data || []).map(x => [x.id, x.nome_fantasia || x.razao_social]));
    const v = x => Number(x.valor ?? x.valor_previsto ?? 0);
    const per = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
    const fat = (fa.data || []).map(x => ({ ...x, fornecedor: nome[x.fornecedor_id] || "", dias: diasAte(x.vencimento) }));
    const ctr = (ct.data || []).map(x => ({ ...x, fornecedor: nome[x.fornecedor_id] || "", dias: x.fim ? diasAte(x.fim) : null }));
    F.d = {
      fornecedores: (fo.data || []).filter(x => x.ativo).length,
      contratos: ctr.length,
      custoContratos: ctr.reduce((t, x) => t + (per[x.periodicidade] ? Number(x.valor) / per[x.periodicidade] : 0), 0),
      custoMes: (fm.data || []).reduce((t, x) => t + v(x), 0),
      aprovar: fat.filter(x => x.status === "recebida"),
      pagar: fat.filter(x => x.status === "aprovada"),
      vencidas: fat.filter(x => x.status !== "prevista" && x.dias < 0),
      naoRecebidas: fat.filter(x => x.status === "prevista" && x.dias < 0),
      renovar: ctr.filter(x => x.dias != null && x.dias >= 0 && x.dias <= 90),
      alertas: al.data || [],
      criticos: (al.data || []).filter(x => x.nivel === "critico"),
      incidentes: (ic.data || []).map(x => ({ ...x, fornecedor: nome[x.fornecedor_id] || "" })),
      foraDoAr: (sv.data || []).map(x => ({ ...x, fornecedor: nome[x.fornecedor_id] || "" })),
    };
    F.erro = "";
    await carregarComprasFc();
  } catch (e) {
    console.error(e);
    if (/JWT|token|401|refresh/i.test(String(e.message || e.code))) { await sbF.auth.signOut(); F.user = null; F.d = null; F.fc = null; F.etapa = "login"; }
    else F.erro = "Não foi possível ler os dados de fornecedores agora.";
  }
}
// Solicitações de Compra: desde a v2.2.0 do Compras, ficam no mesmo projeto do Fornecedores (ypegracrmbiuvvhlxzyh).
// A sessão do Fornecedores (senha + autenticador) também vale para ler as solicitações, respeitando as regras do Compras:
// Financeiro e administradores do Compras veem todas; os demais, as próprias e (gestor/admin de TI) as do setor TI.
const FC_ABERTAS = ["aguardando_aprovacao", "reprovada", "aprovada", "comprada", "comprovante_enviado"];
async function carregarComprasFc() {
  try {
    const { data, error } = await sbF.from("fc_solicitacoes")
      .select("id,titulo,solicitante_nome,setor,status,urgente,necessario_ate,quem_compra,valor_estimado,valor_pago,recorrencia,assinatura_encerrada_em,criado_em")
      .or("status.in.(" + FC_ABERTAS.join(",") + "),and(recorrencia.neq.unica,status.in.(comprada,comprovante_enviado,finalizada))")
      .order("id", { ascending: false }).limit(1000);
    if (error) throw error;
    const ab = data.filter(x => FC_ABERTAS.includes(x.status));
    F.fc = {
      aprovar: ab.filter(x => x.status === "aguardando_aprovacao").length,
      para_comprar: ab.filter(x => x.status === "aprovada" && x.quem_compra === "financeiro").length,
      aguardando_comprovante: ab.filter(x => x.status === "comprada" || (x.status === "aprovada" && x.quem_compra === "solicitante")).length,
      conferir: ab.filter(x => x.status === "comprovante_enviado").length,
      assinaturas: data.filter(x => x.recorrencia && x.recorrencia !== "unica" && !x.assinatura_encerrada_em && ["comprada", "comprovante_enviado", "finalizada"].includes(x.status)).length,
      valor_aberto: ab.filter(x => x.status !== "reprovada").reduce((t, x) => t + Number(x.valor_estimado || 0), 0),
      lista: ab.filter(x => x.status !== "reprovada").map(x => ({ ...x, solicitante: x.solicitante_nome })),
    };
  } catch (e) { console.error("[hub-compras]", e); F.fc = null; }
}
// sem o card de Fornecedores conectado, o Hub não lê as solicitações (as do projeto antigo não valem mais)
const comprasHub = () => F.fc || {};
// evita ficar "Entrando…" para sempre se a conexão travar
const comTempo = (p, ms = 20000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("tempo")), ms))]);
async function loginForn(f) {
  const email = f.querySelector("[name=email]").value.trim().toLowerCase(), senha = f.querySelector("[name=senha]").value;
  F.email = email; lsSet("hub_forn_email", email); F.entrando = true; F.msg = ""; render();
  let error;
  try { ({ error } = await comTempo(sbF.auth.signInWithPassword({ email, password: senha }))); }
  catch (e) { F.entrando = false; F.msg = "O sistema de Fornecedores não respondeu. Recarregue o Hub com Ctrl+F5 e tente de novo."; console.error("Fornecedores:", FN.supabaseUrl, e); render(); return; }
  F.entrando = false;
  if (error) { F.msg = /Invalid login/i.test(error.message) ? "E-mail ou senha incorretos. É a mesma senha do sistema de Fornecedores." : error.message; render(); return; }
  try { if (await comTempo(verificarForn())) { await comTempo(carregarForn()); render(); return; } }
  catch (e) { F.erro = "O sistema de Fornecedores não respondeu ao carregar os dados (" + (e && e.message || e) + "). Clique em Desconectar e tente de novo."; F.msg = F.erro; console.error("[hub-forn] carga travou", e); render(); return; }
  render(); setTimeout(() => $("fTotpHub") && $("fTotpHub").focus(), 50);
}
async function totpForn(f) {
  const code = f.querySelector("[name=codigo]").value.replace(/\D/g, "");
  if (code.length !== 6) { F.msg = "Digite os 6 dígitos do app autenticador."; render(); return; }
  F.entrando = true; F.msg = ""; render();
  let error;
  try { ({ error } = await comTempo(sbF.auth.mfa.challengeAndVerify({ factorId: F.factorId, code }))); }
  catch (e) { error = { message: "O sistema de Fornecedores não respondeu. Tente de novo." }; }
  F.entrando = false;
  if (error) { F.msg = /invalid|expired/i.test(error.message) ? "Código incorreto ou vencido. Use o código atual do app." : error.message; render(); return; }
  if (await verificarForn()) await carregarForn();
  render();
}
let canal = null, rtTimer = null, relogio = null;
function ouvir() {
  if (canal) return;
  canal = sb.channel("hub");
  ["hd_chamados", "hd_tarefas", "onboarding_compras", "onboardings", "ativos"].forEach(t =>
    canal.on("postgres_changes", { event: "*", schema: "public", table: t }, () => { clearTimeout(rtTimer); rtTimer = setTimeout(() => carregar(true), 1500); }));
  canal.subscribe();
  clearInterval(relogio);
  relogio = setInterval(() => { if (document.visibilityState === "visible") carregar(true); }, 120000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.user && S.ultima && Date.now() - S.ultima > 60000) carregar(true); });
setInterval(() => { const u = $("upd"); if (u && S.ultima) u.textContent = "Atualizado há " + rel(new Date(S.ultima).toISOString()); }, 30000);

// ---------- o que precisa de atenção ----------
function atencao(d) {
  const it = []; const agora = Date.now();
  // peso: 0 = vencido/urgente, 1 = hoje, 2 = pendente, 3 = acompanhar
  (d.helpdesk.lista || []).forEach(c => {
    const pausa = c.status === "em_espera" || c.status === "pausado";
    const venc = c.prazo_sla && !pausa && c.aprovacao !== "pendente" ? new Date(c.prazo_sla).getTime() - agora : null;
    let w, cls, peso;
    if (venc != null && venc < 0) { w = "SLA vencido há " + tempo(venc); cls = "bad"; peso = 0; }
    else if (!c.lido_agente) { w = "Não lido"; cls = "warn"; peso = 1; }
    else if (venc != null && venc < 8 * 3600e3) { w = "Vence em " + tempo(venc); cls = "warn"; peso = 1; }
    else if (c.aprovacao === "pendente") { w = "Aguarda aprovação"; cls = "soft"; peso = 3; }
    else if (pausa) { w = HD_ST[c.status]; cls = "soft"; peso = 3; }
    else { w = venc != null ? "Vence em " + tempo(venc) : "Aberto há " + rel(c.criado_em); cls = "soft"; peso = 2; }
    it.push({ s: "helpdesk", t: `${cod(c.id)} · ${c.titulo}`, m: [c.solicitante, c.setor, HD_ST[c.status]].filter(Boolean).join(" · "), w, cls, peso, href: link.chamado(c.id) });
  });
  (d.tarefas.lista || []).filter(t => t.prazo && diasAte(t.prazo) < 0).forEach(t => {
    it.push({ s: "helpdesk", t: "Tarefa: " + t.texto, m: t.chamado_id ? "Chamado " + cod(t.chamado_id) : "Tarefa avulsa", w: "Atrasada " + plural(-diasAte(t.prazo), "dia", "dias"), cls: "bad", peso: 0, href: t.chamado_id ? link.chamado(t.chamado_id) : link.hd("hoje") });
  });
  (d.ativos.compras_lista || []).forEach(c => {
    const aprovar = c.status === "solicitada" || c.status === "enviada";
    it.push({ s: "ativos", t: `Compra: ${c.quantidade}× ${c.item}`, m: [OC_ST[c.status], { onboarding: "Onboarding", reposicao: "Reposição de estoque", infra: "Infraestrutura", chamado: "Chamado", avulsa: "Compra avulsa" }[c.origem], c.valor_unit ? brl(c.valor_unit * c.quantidade) : ""].filter(Boolean).join(" · "), w: aprovar ? "Há " + rel(c.criado_em) : OC_ST[c.status], cls: aprovar ? "warn" : "soft", peso: aprovar ? 2 : 3, href: link.aprov() });
  });
  (d.ativos.vencimentos || []).forEach(v => {
    const n = diasAte(v.data);
    it.push({ s: "ativos", t: `${CAMPO[v.campo] || v.campo} · ${v.dispositivo}`, m: (TIPO[v.tipo] || v.tipo) + " · " + (n < 0 ? "venceu em " : "vence em ") + fDia(v.data), w: n < 0 ? "Vencida há " + plural(-n, "dia", "dias") : n === 0 ? "Vence hoje" : "Em " + plural(n, "dia", "dias"), cls: n <= 0 ? "bad" : n <= 15 ? "warn" : "soft", peso: n <= 0 ? 0 : n <= 15 ? 2 : 3, href: link.ativo(v.dispositivo) });
  });
  (d.ativos.estoque_baixo || []).forEach(e => {
    it.push({ s: "ativos", t: `Estoque baixo: ${e.subtipo || TIPO[e.tipo_ativo] || e.tipo_ativo}`, m: `${e.disponiveis} disponível(is), mínimo ${e.minimo}`, w: e.disponiveis === 0 ? "Zerado" : "Abaixo do mínimo", cls: e.disponiveis === 0 ? "bad" : "warn", peso: e.disponiveis === 0 ? 1 : 2, href: link.ga() });
  });
  (d.ativos.onb_lista || []).forEach(o => {
    const n = o.data_admissao ? diasAte(o.data_admissao) : null;
    it.push({ s: "ativos", t: `Onboarding #${o.numero} · ${o.nome}`, m: [o.departamento, ONB_ST[o.status] || o.status].filter(Boolean).join(" · "), w: n == null ? "Sem data" : n < 0 ? "Admissão passou" : n === 0 ? "Admissão hoje" : "Admissão em " + plural(n, "dia", "dias"), cls: n != null && n <= 2 ? "bad" : n != null && n <= 7 ? "warn" : "soft", peso: n != null && n <= 2 ? 1 : 2, href: link.onb(o.numero) });
  });
  (comprasHub().lista || []).forEach(s => {
    const prazo = s.necessario_ate ? diasAte(s.necessario_ate) : null;
    const peso = s.urgente ? 1 : s.status === "aguardando_aprovacao" || s.status === "comprovante_enviado" ? 2 : 3;
    it.push({ s: "compras", t: `${cod(s.id)} · ${s.titulo}`, m: [s.solicitante, FC_ST[s.status], s.valor_estimado ? brl(s.valor_estimado) : ""].filter(Boolean).join(" · "), w: s.urgente ? "Urgente" : prazo != null ? (prazo < 0 ? "Prazo passou" : "Até " + fDia(s.necessario_ate)) : "Há " + rel(s.criado_em), cls: s.urgente || (prazo != null && prazo < 0) ? "bad" : peso === 2 ? "warn" : "soft", peso, href: link.sol(s.id) });
  });
  const fd = tem("fornecedores") && F.d;
  if (fd) {
    // alertas das automações (vencimento, renovação, cancelamento, não recebida, duplicada, aumento de valor, licenças)
    fd.alertas.forEach(a => it.push({ s: "fornecedores", t: a.titulo, m: a.detalhe, w: a.nivel === "critico" ? "Crítico" : "Há " + rel(a.criado_em), cls: a.nivel === "critico" ? "bad" : "warn", peso: a.nivel === "critico" ? 0 : 2, href: link.fn(GF_AL[a.tipo] || "alertas") }));
    fd.aprovar.forEach(x => it.push({ s: "fornecedores", t: `Fatura a aprovar: ${x.fornecedor}`, m: [x.numero_nf && "NF " + x.numero_nf, brl(x.valor), "vence " + fDia(x.vencimento), x.divergencia && "acima do contratado"].filter(Boolean).join(" · "), w: x.dias < 0 ? "Vencida" : x.dias <= 3 ? "Vence em " + plural(x.dias, "dia", "dias") : "A aprovar", cls: x.dias <= 3 ? "bad" : "warn", peso: x.dias <= 3 ? 1 : 2, href: link.fn("faturas") }));
    fd.foraDoAr.forEach(x => it.push({ s: "fornecedores", t: `${x.situacao === "fora" ? "Fora do ar" : "Degradado"}: ${x.nome}`, m: [x.fornecedor, x.criticidade && "criticidade " + (GF_SEV[x.criticidade] || x.criticidade)].filter(Boolean).join(" · "), w: x.situacao === "fora" ? "Fora do ar" : "Degradado", cls: x.situacao === "fora" ? "bad" : "warn", peso: x.situacao === "fora" ? 0 : 1, href: link.fn("servicos") }));
    fd.incidentes.forEach(x => it.push({ s: "fornecedores", t: `Incidente: ${x.titulo}`, m: [x.fornecedor, x.chamado && "protocolo " + x.chamado, "severidade " + (GF_SEV[x.severidade] || x.severidade)].filter(Boolean).join(" · "), w: x.sla_violado ? "SLA violado" : "Aberto há " + rel(x.inicio), cls: x.sla_violado || x.severidade === "critica" ? "bad" : x.severidade === "alta" ? "warn" : "soft", peso: x.sla_violado || x.severidade === "critica" ? 0 : x.severidade === "alta" ? 1 : 2, href: link.fn("incidentes") }));
  }
  return it.sort((a, b) => a.peso - b.peso);
}

// ---------- tela ----------
function saudacao() { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; }
function primeiroNome(d) { const n = (d.nome || "").trim().split(/\s+/)[0]; return n || d.eu.split("@")[0].split(".")[0].replace(/^./, c => c.toUpperCase()); }
function resumoFrase(d) {
  const p = [];
  if (num(d.helpdesk.sla_vencido)) p.push(`<b>${plural(num(d.helpdesk.sla_vencido), "chamado", "chamados")}</b> com SLA vencido`);
  if (num(d.helpdesk.nao_lidos)) p.push(`<b>${plural(num(d.helpdesk.nao_lidos), "chamado não lido", "chamados não lidos")}</b>`);
  if (num(d.tarefas.atrasadas)) p.push(`<b>${plural(num(d.tarefas.atrasadas), "tarefa atrasada", "tarefas atrasadas")}</b>`);
  const fcH = comprasHub(), aprov = num(d.ativos.compras_aprovar) + num(fcH.aprovar);
  if (aprov) p.push(`<b>${plural(aprov, "compra", "compras")}</b> aguardando aprovação`);
  if (num(fcH.conferir)) p.push(`<b>${plural(num(fcH.conferir), "comprovante", "comprovantes")}</b> para conferir`);
  if (tem("fornecedores") && F.d) {
    if (F.d.aprovar.length) p.push(`<b>${plural(F.d.aprovar.length, "fatura de TI", "faturas de TI")}</b> para aprovar`);
    if (F.d.vencidas.length) p.push(`<b>${plural(F.d.vencidas.length, "fatura de TI vencida", "faturas de TI vencidas")}</b>`);
    if (F.d.foraDoAr.length) p.push(`<b>${plural(F.d.foraDoAr.length, "serviço", "serviços")}</b> de fornecedor com problema`);
    if (F.d.criticos.length) p.push(`<b>${plural(F.d.criticos.length, "alerta crítico", "alertas críticos")}</b> de fornecedores`);
  }
  if (!p.length) return "Nada urgente agora. Tudo em dia nos sistemas.";
  const ult = p.pop(); return (p.length ? p.join(", ") + " e " + ult : ult) + ".";
}
function met(label, n, href, nivel) {
  const v = num(n); const cls = v === 0 ? "zero" : nivel || "";
  return `<li><a href="${esc(href)}" target="_blank" rel="noopener"><span class="lbl">${esc(label)}</span><span class="n ${cls}">${v}</span>${ICON("chev").replace('class="i"', 'class="i chev"')}</a></li>`;
}
function cardSistema(s, nome, dominio, icone, big, bigLbl, mets, extra, foot) {
  return `<section class="card sc" data-s="${s}" aria-label="${esc(nome)}"><div class="stripe"></div>
    <div class="sch"><div class="sico">${ICON(icone)}</div><div><b>${esc(nome)}</b><small>${esc(dominio)}</small></div>
      <a class="open" href="${esc(URL_[s])}" target="_blank" rel="noopener">Abrir ${ICON("ext")}</a></div>
    <div class="big"><strong>${num(big)}</strong><span>${esc(bigLbl)}</span></div>
    ${extra || ""}
    <ul class="mets">${mets.join("")}</ul>
    ${foot ? `<div class="foot">${foot}</div>` : ""}</section>`;
}
function cardsHTML(d) {
  const h = d.helpdesk, a = d.ativos, c = comprasHub();
  const ps = a.por_status || {}, tot = Object.values(ps).reduce((x, y) => x + num(y), 0) || 1;
  const cores = { "Em uso": "var(--s1)", "Disponível": "var(--s2)", "Reservado": "#8b5cf6", "Manutenção": "#d99a06", "Descartado": "var(--faint)" };
  const ordem = ["Em uso", "Disponível", "Reservado", "Manutenção", "Descartado"].filter(k => num(ps[k]));
  const split = `<div class="split" role="img" aria-label="${esc(ordem.map(k => `${k}: ${ps[k]}`).join(", "))}">${ordem.map(k => `<i style="width:${(num(ps[k]) / tot * 100).toFixed(2)}%;background:${cores[k]}"></i>`).join("")}</div>
    <div class="legend">${ordem.map(k => `<span><em style="background:${cores[k]}"></em>${esc(k)} ${num(ps[k])}</span>`).join("")}</div>`;
  const vencem = (a.vencimentos || []).length;
  const abertoFc = num(c.aprovar) + num(c.para_comprar) + num(c.aguardando_comprovante) + num(c.conferir);
  return `<div class="sys">
    ${!tem("helpdesk") ? "" : cardSistema("helpdesk", "Helpdesk", "chamados.grupozerbini.com.br", "help", h.abertos, "chamados em aberto", [
      met("SLA vencido", h.sla_vencido, link.hd("painel"), "bad"),
      met("Novos ou não lidos", Math.max(num(h.novos), num(h.nao_lidos)), link.hd("painel"), "warn"),
      met("Vencem hoje", h.sla_hoje, link.hd("painel"), "warn"),
      met("Aguardando colaborador", h.aguardando, link.hd("painel")),
      met("Aguardando aprovação da gerência", h.aprovacao, link.hd("painel")),
      met("Minhas tarefas atrasadas", d.tarefas.atrasadas, link.hd("hoje"), "bad"),
    ], "", `Últimos 7 dias: <b>${num(h.abertos_7d)}</b> abertos · <b>${num(h.resolvidos_7d)}</b> resolvidos`)}
    ${!tem("ativos") ? "" : cardSistema("ativos", "Gestão de Ativos", "ativos.grupozerbini.com.br", "box", a.total, "ativos no inventário", [
      met("Compras para aprovar", a.compras_aprovar, link.aprov(), "warn"),
      met("Compras em andamento", a.compras_andamento, link.aprov()),
      met("Onboardings em aberto", a.onboardings, link.ga(), "warn"),
      met("Garantias e licenças a vencer", vencem, link.ga(), "warn"),
      met("Itens abaixo do estoque mínimo", (a.estoque_baixo || []).length, link.ga(), "bad"),
    ], split, "")}
    ${!tem("compras") ? "" : cardSistema("compras", "Solicitações de Compra", "compras.grupozerbini.com.br", "cart", abertoFc, "solicitações em andamento", [
      met("Aguardando aprovação", c.aprovar, link.fc("aprovacoes"), "warn"),
      met("Para comprar", c.para_comprar, link.fc("andamento"), "warn"),
      met("Aguardando comprovante", c.aguardando_comprovante, link.fc("todas")),
      met("Comprovantes para conferir", c.conferir, link.fc("conferencia"), "warn"),
      met("Assinaturas ativas", c.assinaturas, link.fc("assinaturas"), "ok"),
    ], F.fc ? "" : `<p class="muted" style="margin:0 0 8px;font-size:13px">Conecte o card de Fornecedores para ver as solicitações (mesmo login, com o autenticador).</p>`,
      !F.fc ? "" : num(c.valor_aberto) ? `Valor estimado em aberto: <b>${esc(brl(c.valor_aberto))}</b>` : "Nenhum valor em aberto")}
    ${tem("fornecedores") ? cardForn() : ""}
  </div>`;
}

function cardForn() {
  const cab = `<div class="stripe"></div>
    <div class="sch"><div class="sico">${ICON("truck")}</div><div><b>Fornecedores e Despesas de TI</b><small>fornecedores.grupozerbini.com.br</small></div>
      <a class="open" href="${esc(link.fn())}" target="_blank" rel="noopener">Abrir ${ICON("ext")}</a></div>`;
  const msg = F.msg ? `<div class="err">${esc(F.msg)}</div>` : "";
  if (F.etapa === "totp") return `<section class="card sc" data-s="fornecedores" aria-label="Fornecedores">${cab}
    <form class="flog" id="fFornTotp"><p class="muted">Digite o código de 6 dígitos do app autenticador (<b>Fornecedores TI</b>) para <b>${esc(F.email)}</b>.</p>
      <input id="fTotpHub" name="codigo" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required aria-label="Código do app autenticador">
      ${msg}
      <button class="btn" ${F.entrando ? "disabled" : ""}>${F.entrando ? "Confirmando…" : "Confirmar código"}</button>
      <button type="button" class="linkbtn" data-act="fsair">Usar outra conta</button></form></section>`;
  if (!F.user) return `<section class="card sc" data-s="fornecedores" aria-label="Fornecedores">${cab}
    <form class="flog" id="fForn"><p class="muted">Login próprio, com senha forte e app autenticador. Entre uma vez; o hub lembra por 7 dias.</p>
      <input name="email" type="email" autocomplete="username" placeholder="E-mail" required value="${esc(F.email)}" aria-label="E-mail do sistema de fornecedores">
      <input name="senha" type="password" autocomplete="current-password" placeholder="Senha" required aria-label="Senha do sistema de fornecedores">
      ${msg}
      <button class="btn" ${F.entrando ? "disabled" : ""}>${F.entrando ? "Entrando…" : "Conectar fornecedores"}</button></form></section>`;
  const d = F.d;
  if (!d) return `<section class="card sc" data-s="fornecedores">${cab}
    <div class="foot">${F.erro ? esc(F.erro) + ` <button class="linkbtn" style="font-size:12px;float:right" data-act="fsair">Desconectar</button>` : "Carregando…"}</div></section>`;
  return cardSistema("fornecedores", "Fornecedores e Despesas de TI", "fornecedores.grupozerbini.com.br", "truck", d.contratos, "contratos vigentes", [
    met("Faturas a aprovar", d.aprovar.length, link.fn("faturas"), "warn"),
    met("Faturas a pagar", d.pagar.length, link.fn("faturas"), "warn"),
    met("Faturas vencidas em aberto", d.vencidas.length + d.naoRecebidas.length, link.fn("faturas"), "bad"),
    met("Contratos vencendo em 90 dias", d.renovar.length, link.fn("contratos"), "warn"),
    met("Alertas críticos", d.criticos.length, link.fn("alertas"), "bad"),
    met("Incidentes em aberto", d.incidentes.length, link.fn("incidentes"), "warn"),
  ], "", `Custo no mês: <b>${esc(brl(d.custoMes))}</b> · contratos <b>${esc(brl(d.custoContratos))}</b>/mês <button class="linkbtn" style="font-size:12px;float:right" data-act="fsair">Desconectar</button>`);
}
function atencaoHTML(d) {
  const todos = atencao(d);
  const cont = { tudo: todos.length, helpdesk: 0, ativos: 0, compras: 0, fornecedores: 0 }; todos.forEach(i => cont[i.s]++);
  const lista = S.filtro === "tudo" ? todos : todos.filter(i => i.s === S.filtro);
  const chip = (k, l) => `<button class="chip ${S.filtro === k ? "on" : ""}" data-act="filtro" data-v="${k}" aria-pressed="${S.filtro === k}">${l} ${cont[k]}</button>`;
  return `<section class="card panel" aria-label="Precisa de você">
    <div class="ph"><h2>Precisa de você</h2><span class="cnt">mais urgente primeiro</span></div>
    <div class="filt">${chip("tudo", "Tudo")}${tem("helpdesk") ? chip("helpdesk", "Helpdesk") : ""}${tem("ativos") ? chip("ativos", "Ativos") : ""}${tem("compras") ? chip("compras", "Compras") : ""}${tem("fornecedores") && F.d ? chip("fornecedores", "Fornecedores") : ""}</div>
    ${lista.length ? `<ul class="att">${lista.slice(0, 14).map(i => `<li><a href="${esc(i.href)}" target="_blank" rel="noopener">
      <span class="tag ${i.s}">${{ helpdesk: "Helpdesk", ativos: "Ativos", compras: "Compras", fornecedores: "Fornec." }[i.s]}</span>
      <span class="t" title="${esc(i.t)}">${esc(i.t)}</span>
      <span class="w ${i.cls}">${esc(i.w)}</span>
      <span class="m">${esc(i.m)}</span></a></li>`).join("")}</ul>
      ${lista.length > 14 ? `<p class="faint" style="margin:8px 6px 0;font-size:13px">E mais ${lista.length - 14}. Abra o sistema para ver tudo.</p>` : ""}`
      : `<div class="empty"><b>Tudo em dia</b>Nada pendente ${S.filtro === "tudo" ? "nos sistemas" : "aqui"}.</div>`}
  </section>`;
}
function tarefasHTML(d) {
  const t = d.tarefas, l = t.lista || [];
  return `<section class="card panel" aria-label="Minhas tarefas">
    <div class="ph"><h2>Minhas tarefas</h2><span class="cnt">${num(t.atrasadas) ? `${num(t.atrasadas)} atrasada(s)` : ""}${num(t.atrasadas) && num(t.hoje) ? " · " : ""}${num(t.hoje) ? `${num(t.hoje)} para hoje` : ""}</span>
      <a class="more" href="${esc(link.hd("hoje"))}" target="_blank" rel="noopener">Abrir Hoje</a></div>
    ${l.length ? `<ul class="tk">${l.map(x => { const n = x.prazo ? diasAte(x.prazo) : null; const cls = n != null && n < 0 ? "bad" : n === 0 ? "warn" : "";
      return `<li><span class="dot ${cls}"></span><a href="${esc(x.chamado_id ? link.chamado(x.chamado_id) : link.hd("hoje"))}" target="_blank" rel="noopener"><span class="tx" title="${esc(x.texto)}">${esc(x.texto)}</span>
        <small>${n == null ? "Sem prazo" : n < 0 ? `Atrasada desde ${fDia(x.prazo)}` : n === 0 ? `Hoje${x.prazo_hora ? " às " + esc(String(x.prazo_hora).slice(0, 5)) : ""}` : `${fDia(x.prazo)}`}${x.chamado_id ? " · Chamado " + cod(x.chamado_id) : ""}</small></a></li>`; }).join("")}</ul>`
      : `<div class="empty"><b>Sem tarefas</b>Nenhuma tarefa sua para os próximos 7 dias.</div>`}
  </section>`;
}
function graficoHTML(d) {
  const s = d.helpdesk.serie || []; if (!s.length) return "";
  const W = 380, H = 150, padL = 22, padB = 20, padT = 8, n = s.length;
  const max = Math.max(4, ...s.map(x => Math.max(num(x.abertos), num(x.resolvidos))));
  const passo = Math.ceil(max / 4); const topo = passo * 4;
  const gw = (W - padL) / n, bw = Math.max(3, Math.min(9, gw / 2 - 2));
  const y = v => padT + (H - padT - padB) * (1 - v / topo);
  let g = "";
  for (let k = 0; k <= 4; k++) { const v = passo * k, yy = y(v).toFixed(1); g += `<line x1="${padL}" x2="${W}" y1="${yy}" y2="${yy}" stroke="var(--grid)"/><text x="${padL - 6}" y="${(+yy + 4)}" text-anchor="end">${v}</text>`; }
  s.forEach((x, i) => {
    const cx = padL + gw * i + gw / 2, a = num(x.abertos), r = num(x.resolvidos);
    const dia = String(x.dia).slice(8, 10) + "/" + String(x.dia).slice(5, 7);
    g += `<g><title>${dia}: ${a} aberto(s), ${r} resolvido(s)</title>
      <rect x="${(cx - bw - 1).toFixed(1)}" y="${y(a).toFixed(1)}" width="${bw}" height="${(y(0) - y(a)).toFixed(1)}" rx="2" fill="var(--s1)"/>
      <rect x="${(cx + 1).toFixed(1)}" y="${y(r).toFixed(1)}" width="${bw}" height="${(y(0) - y(r)).toFixed(1)}" rx="2" fill="var(--s2)"/></g>`;
    if (i % 2 === (n - 1) % 2) g += `<text x="${cx.toFixed(1)}" y="${H - 5}" text-anchor="middle">${dia.slice(0, 2)}</text>`;
  });
  const ta = s.reduce((x, v) => x + num(v.abertos), 0), tr = s.reduce((x, v) => x + num(v.resolvidos), 0);
  return `<section class="card panel chart" aria-label="Chamados nos últimos 14 dias">
    <div class="ph"><h2>Chamados · 14 dias</h2><a class="more" href="${esc(link.hd("indicadores"))}" target="_blank" rel="noopener">Indicadores</a></div>
    <div class="kpis"><div><b>${ta}</b>abertos</div><div><b>${tr}</b>resolvidos</div><div><b>${ta - tr > 0 ? "+" : ""}${ta - tr}</b>saldo da fila</div></div>
    <div class="ck"><span><em style="background:var(--s1)"></em>Abertos</span><span><em style="background:var(--s2)"></em>Resolvidos</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chamados abertos e resolvidos por dia nos últimos 14 dias">${g}</svg>
  </section>`;
}
const MENU = [["helpdesk", "Helpdesk", "help"], ["ativos", "Gestão de Ativos", "box"], ["compras", "Compras", "cart"], ["fornecedores", "Fornecedores", "truck"], ["metricas", "Métricas", "metricas"], ["reenvios", "Reenvios", "reenvios"]];
function nomeUsuario() { return ((S.d && S.d.nome) || "").trim() || S.user.email.split("@")[0].split(/[._-]+/).filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join(" "); }
function topoHTML() {
  const naPerm = telaPermissoes();
  const nome = nomeUsuario(), partes = nome.split(/\s+/);
  const ini = (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
  return `<header class="top"><div class="topin">
    <div class="brand">${LOGO}<div><b>Zerbini Hub de TI</b><small>Grupo Zerbini</small></div></div>
    <span class="upd" id="upd">${S.ultima ? "Atualizado há " + rel(new Date(S.ultima).toISOString()) : ""}</span>
    <button class="ib" id="bRef" data-act="atualizar" title="Atualizar agora" aria-label="Atualizar agora">${ICON("ref")}</button>
    ${BT_TEMA}
    <div class="who" title="${esc(S.user.email)}"><span class="avatar" aria-hidden="true">${esc(ini)}</span><span>${esc(nome)}</span></div>
    <button class="ib" data-act="sair" title="Sair" aria-label="Sair">${ICON("out")}</button>
  </div></header>
  <nav class="tabs" aria-label="Sistemas"><div class="tabsin"><a ${naPerm ? "" : `class="active" aria-current="page"`} href="#">${ICON("dash")} Painel</a>${!S.d ? "" : MENU.filter(m => URL_[m[0]] && tem(m[0])).map(([k, n, ic]) => `<a href="${esc(URL_[k])}" target="_blank" rel="noopener">${ICON(ic)} ${n}</a>`).join("")}${S.d && S.d.admin ? `<a class="perm${naPerm ? " active" : ""}" ${naPerm ? `aria-current="page"` : ""} href="#permissoes">${ICON("lock")} Permissões</a>` : ""}</div></nav>`;
}
const RODAPE = `<footer class="rodape">© ${new Date().getFullYear()} Grupo Zerbini · Zerbini Hub de TI</footer>`;
function render() {
  const root = $("root");
  if (!S.user) { root.innerHTML = gateHTML(); return; }
  if (S.semAcesso) {
    root.innerHTML = molduraLogin(`<div class="card"><h2>Sem acesso</h2><p>A conta <b>${esc(S.user.email)}</b> não está liberada para o Zerbini Hub de TI.</p><button class="btn" data-act="sair">Sair</button></div>`);
    return;
  }
  const d = S.d;
  if (!d) {
    root.innerHTML = topoHTML() + `<main>${S.erro ? `<div class="err">${esc(S.erro)}</div>` : ""}<div class="sys">${'<div class="card sk" style="height:300px"></div>'.repeat(3)}</div></main>${RODAPE}`;
    return;
  }
  if (telaPermissoes()) { renderPermissoes(root); return; }
  // mantém o que estava sendo digitado no card de fornecedores ao redesenhar
  const ae = document.activeElement;
  const foco = ae && ae.tagName === "INPUT" && ae.name && ae.closest("#fForn,#fFornTotp") ? ae.name : null;
  const guard = {}; document.querySelectorAll("#fForn input,#fFornTotp input").forEach(i => { if (i.name) guard[i.name] = i.value; });
  const dataTxt = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  root.innerHTML = topoHTML() + `<main>
    ${S.erro ? `<div class="err" style="margin-bottom:12px">${esc(S.erro)}</div>` : ""}
    <div class="hello"><h1>${saudacao()}, ${esc(primeiroNome(d))}.</h1><p><span class="faint">${esc(dataTxt.charAt(0).toUpperCase() + dataTxt.slice(1))}${d.sistemas && !d.sistemas.length ? "</span>" : ` ·</span> ${resumoFrase(d)}`}</p></div>
    ${d.sistemas && !d.sistemas.length ? `<section class="card panel" style="margin-top:20px"><div class="empty"><b>Nenhum sistema liberado</b>Peça à TI para liberar os sistemas que você usa.</div></section>` : `${cardsHTML(d)}
    <div class="grid2${tem("helpdesk") ? "" : " so1"}">${atencaoHTML(d)}${tem("helpdesk") ? `<div class="side">${tarefasHTML(d)}${graficoHTML(d)}</div>` : ""}</div>`}
  </main>${RODAPE}`;
  document.querySelectorAll("#fForn input,#fFornTotp input").forEach(i => { if (guard[i.name] && i.name !== "email") i.value = guard[i.name]; });
  if (foco) { const el = document.querySelector(`#fForn [name="${foco}"],#fFornTotp [name="${foco}"]`); if (el) el.focus(); }
}

// ---------- eventos ----------
document.addEventListener("submit", e => {
  e.preventDefault();
  if (e.target.id === "fEmail") loginEmail(e.target);
  if (e.target.id === "fCodigo") loginCodigo(e.target);
  if (e.target.id === "fForn") loginForn(e.target);
  if (e.target.id === "fFornTotp") totpForn(e.target);
});
document.addEventListener("click", async e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act;
  if (a === "lsenha") { L.senha = !L.senha; L.msg = ""; render(); }
  else if (a === "lvoltar") { L.etapa = "email"; L.msg = ""; render(); }
  else if (a === "filtro") { S.filtro = el.dataset.v; render(); }
  else if (a === "atualizar") carregar();
  else if (a === "tema") { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; lsSet("hub_tema", t); }
  else if (a === "fsair") { await sbF.auth.signOut(); F.user = null; F.d = null; F.fc = null; F.etapa = "login"; F.msg = ""; F.erro = ""; render(); }
  else if (a === "sair") { await sbF.auth.signOut(); F.user = null; F.d = null; F.fc = null; F.etapa = "login"; if (canal) { sb.removeChannel(canal); canal = null; } clearInterval(relogio); await sb.auth.signOut(); S.user = null; S.d = null; S.semAcesso = false; L.etapa = "email"; render(); }
});

// ---------- início ----------
try { localStorage.removeItem("hub-forn-auth"); } catch (e) { }   // sessão do sistema de fornecedores antigo
// espera metricas.js e reenvios.js, que acrescentam os cartões deles, antes da primeira leitura
const pronto = new Promise(ok => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", ok, { once: true }) : ok());
sb.auth.onAuthStateChange((ev, sess) => {
  const u = sess && sess.user;
  if (u && (!S.user || S.user.id !== u.id)) { S.user = u; S.d = null; render(); setTimeout(() => pronto.then(() => carregar()).then(() => { if (!S.semAcesso) ouvir(); }), 0); }
  else if (!u && S.user) { S.user = null; S.d = null; render(); }
});
verificarForn().then(ok => { if (ok && S.user) carregarForn().then(render); else if (S.user) render(); }).catch(e => console.error(e));
sb.auth.getSession().then(({ data }) => { if (!data.session) render(); });
