// Zerbini Hub de TI — aba "Permissões" (só administradores do hub)
// Carregado ANTES do app.js, que chama renderPermissoes(). Quem entra no hub e quais sistemas cada pessoa vê.
// A regra fica no banco: as funções hub_acesso_* recusam quem não é administrador.
"use strict";
const P = { acessos: null, pessoas: [], erro: "", ok: "", ocupado: false, remover: "", email: "", novos: [], lendo: false };

async function carregarPermissoes() {
  P.lendo = true;
  const { data, error } = await sb.rpc("hub_acessos_listar");
  P.lendo = false;
  if (error) { console.error("[hub-perm]", error); P.erro = "Não foi possível ler as permissões agora."; }
  else { P.acessos = data.acessos; P.pessoas = data.pessoas; }
  render();
}
// Executa a mudança e relê a lista: a tela mostra sempre o que está gravado.
async function mudarPermissao(fn, args, ok) {
  if (P.ocupado) return false;
  P.ocupado = true; P.erro = ""; P.ok = ""; P.remover = ""; render();
  let falha = "";
  try { const { error } = await sb.rpc(fn, args); if (error) falha = error.code === "P0001" ? error.message + "." : "Não foi possível salvar. Tente de novo."; }
  catch (e) { console.error("[hub-perm]", e); falha = "Não foi possível salvar. Tente de novo."; }
  P.ocupado = false; P.erro = falha; P.ok = falha ? "" : ok;
  await carregarPermissoes();
  return !falha;
}
const salvarAcesso = (a, ok) => mudarPermissao("hub_acesso_salvar", { p_email: a.email, p_sistemas: a.sistemas, p_admin: a.admin }, ok);
const alternar = (lista, k) => lista.includes(k) ? lista.filter(x => x !== k) : [...lista, k];

function chipsSistemas(ligados, act, email) {
  return MENU.map(([k, n]) => { const on = ligados.includes(k);
    return `<button type="button" class="chip${on ? " on" : ""}" data-act="${act}" data-v="${k}" data-email="${esc(email)}" aria-pressed="${on}" ${P.ocupado ? "disabled" : ""}>${n}</button>`; }).join("");
}
function linhaAcesso(a) {
  const eu = a.email === S.d.eu, trava = P.ocupado || eu ? "disabled" : "";
  const conf = P.remover === a.email;
  return `<li><div class="pq"><b>${esc(a.nome || a.email.split("@")[0])}${eu ? " (você)" : ""}</b><small title="${esc(a.email)}">${esc(a.email)}</small>
      ${a.tem_conta ? "" : `<small class="sem">Ainda sem conta: precisa entrar uma vez no Helpdesk.</small>`}</div>
    <div class="ps" role="group" aria-label="Sistemas de ${esc(a.nome || a.email)}">${chipsSistemas(a.sistemas, "psis", a.email)}</div>
    <div class="pa"><button type="button" class="chip${a.admin ? " on" : ""}" data-act="padm" data-email="${esc(a.email)}" aria-pressed="${a.admin}" title="Administradores mudam as permissões de todos" ${trava}>Administrador</button>
      <button type="button" class="linkbtn" data-act="${conf ? "premok" : "prem"}" data-email="${esc(a.email)}" ${trava}>${conf ? "Confirmar" : "Remover"}</button></div></li>`;
}
function permissoesHTML() {
  return `<main><div class="hello"><h1>Permissões</h1><p>Escolha quem entra no hub e quais sistemas cada pessoa vê. As mudanças valem na hora para quem abrir o hub, e em até 2 minutos para quem já está com ele aberto.</p></div>
    ${P.erro ? `<div class="err" role="alert" style="margin-top:16px">${esc(P.erro)}</div>` : ""}${P.ok ? `<div class="okm" role="status" style="margin-top:16px">${esc(P.ok)}</div>` : ""}
    <form class="card panel pform" id="fPerm"><div class="ph" style="margin:0"><h2>Liberar uma pessoa</h2></div>
      <label class="fld"><span>E-mail</span><input id="pEmail" type="email" list="pPessoas" autocomplete="off" placeholder="nome.sobrenome@grupozerbini.com.br" required value="${esc(P.email)}"></label>
      <datalist id="pPessoas">${P.pessoas.map(p => `<option value="${esc(p.email)}">${esc(p.nome)}</option>`).join("")}</datalist>
      <div class="ps" role="group" aria-label="Sistemas para liberar">${chipsSistemas(P.novos, "pnovo", "")}</div>
      <button class="btn" ${P.ocupado ? "disabled" : ""}>Liberar acesso</button></form>
    <section class="card panel" style="margin-top:16px" aria-label="Pessoas com acesso"><div class="ph"><h2>Pessoas com acesso</h2>${P.acessos ? `<span class="cnt">${P.acessos.length}</span>` : ""}</div>
      ${P.acessos ? `<ul class="pl">${P.acessos.map(linhaAcesso).join("")}</ul>` : `<div class="empty">${P.erro ? "Lista indisponível." : "Carregando…"}</div>`}
      <p class="muted" style="margin:12px 4px 0;font-size:12.5px">Isto controla o que aparece no hub. Dentro de cada sistema continuam valendo o login e o perfil da pessoa naquele sistema.</p></section></main>`;
}
// redesenha sem perder o foco (o hub atualiza sozinho)
function renderPermissoes(root) {
  if (!P.acessos && !P.erro && !P.lendo) carregarPermissoes();
  const ae = document.activeElement;
  const alvo = ae && ae.dataset && ae.dataset.act && ae.closest("main") ? [...ae.closest("main").querySelectorAll("button")].indexOf(ae) : -1;
  const noEmail = ae && ae.id === "pEmail";
  root.innerHTML = topoHTML() + permissoesHTML() + RODAPE;
  if (noEmail) $("pEmail").focus();
  else if (alvo >= 0) { const b = root.querySelectorAll("main button")[alvo]; if (b) b.focus(); }
}

document.addEventListener("input", e => { if (e.target.id === "pEmail") P.email = e.target.value; });
document.addEventListener("submit", async e => {
  if (e.target.id !== "fPerm") return;
  const email = P.email.trim().toLowerCase();
  P.ok = "";
  if (!/^[^@\s]+@grupozerbini\.com\.br$/.test(email)) P.erro = "Use um e-mail @grupozerbini.com.br.";
  else if ((P.acessos || []).some(a => a.email === email)) P.erro = "Essa pessoa já está na lista abaixo.";
  else if (!P.novos.length) P.erro = "Escolha pelo menos um sistema.";
  else {
    if (await salvarAcesso({ email, sistemas: P.novos, admin: false }, `Acesso liberado para ${email}.`)) { P.email = ""; P.novos = []; render(); }
    return;
  }
  render();
});
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, a = (P.acessos || []).find(x => x.email === el.dataset.email);
  if (act === "pnovo") { P.novos = alternar(P.novos, el.dataset.v); render(); }
  else if (act === "sair") { Object.assign(P, { acessos: null, pessoas: [], erro: "", ok: "", remover: "", email: "", novos: [] }); history.replaceState(null, "", location.pathname); }
  else if (!a) return;
  else if (act === "psis") salvarAcesso({ ...a, sistemas: alternar(a.sistemas, el.dataset.v) }, `Permissões de ${a.nome || a.email} salvas.`).then(ok => { if (ok && a.email === S.d.eu) carregar(true); });
  else if (act === "padm") salvarAcesso({ ...a, admin: !a.admin }, `Permissões de ${a.nome || a.email} salvas.`);
  else if (act === "prem") { P.remover = a.email; render(); }
  else if (act === "premok") mudarPermissao("hub_acesso_remover", { p_email: a.email }, `Acesso de ${a.nome || a.email} removido.`);
});
window.addEventListener("hashchange", () => { if (!S.user) return; P.erro = P.ok = P.remover = ""; P.acessos = null; render(); });
