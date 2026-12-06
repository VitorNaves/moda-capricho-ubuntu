import { $, esc, sessao, api, get, post, toast, erro, pode, carregando } from './core.js';

const ROTAS = [
  { id: 'painel', nome: 'Painel', min: 'caixa', mod: './pages/painel.js' },
  { id: 'caixa', nome: 'Caixa', min: 'caixa', mod: './pages/caixa.js' },
  { id: 'produtos', nome: 'Produtos', min: 'caixa', mod: './pages/produtos.js' },
  { id: 'estoque', nome: 'Estoque', min: 'caixa', mod: './pages/estoque.js' },
  { id: 'etiquetas', nome: 'Etiquetas', min: 'gerente', mod: './pages/etiquetas.js' },
  { id: 'vendas', nome: 'Vendas', min: 'caixa', mod: './pages/vendas.js' },
  { id: 'financeiro', nome: 'Financeiro', min: 'gerente', mod: './pages/financeiro.js' },
  { id: 'auditoria', nome: 'Histórico', min: 'gerente', mod: './pages/auditoria.js' },
  { id: 'usuarios', nome: 'Usuários', min: 'admin', mod: './pages/usuarios.js' },
  { id: 'config', nome: 'Configurações', min: 'admin', mod: './pages/config.js' },
];
const PAPEL = { admin: 'Administrador', gerente: 'Gerente', caixa: 'Caixa' };
const LOGO = '<span class="logo">Capricho</span>';
const app = $('#app');
let paginaAtual = null;

function telaLogin(msg = '') {
  app.innerHTML = `<div class="login-wrap"><form class="login-card" id="f-login" autocomplete="on">
    ${LOGO.replace('class="logo"', 'class="logo"')}<p class="sub">Acesso ao sistema da loja</p>
    ${msg ? `<div class="alert err" role="alert" style="margin-bottom:14px">${esc(msg)}</div>` : ''}
    <div class="stack">
      <div class="field"><label for="lg">Usuário</label><input id="lg" type="text" name="login" autocomplete="username" autocapitalize="none" required></div>
      <div class="field"><label for="sn">Senha</label><input id="sn" type="password" name="senha" autocomplete="current-password" required></div>
      <button class="btn primary block lg" type="submit">Entrar</button>
    </div></form></div>`;
  $('#lg').focus();
  $('#f-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const r = await post('/auth/login', { login: $('#lg').value.trim(), senha: $('#sn').value });
      sessao.usuario = r.usuario;
      iniciar();
    } catch (err) { telaLogin(err.message); }
  });
}

function telaTrocarSenha(msg = '', voluntaria = false) {
  app.innerHTML = `<div class="login-wrap"><form class="login-card" id="f-troca">
    <span class="logo">Capricho</span><p class="sub">Defina uma nova senha para continuar</p>
    ${msg ? `<div class="alert err" role="alert" style="margin-bottom:14px">${esc(msg)}</div>` : ''}
    <div class="stack">
      <div class="field"><label for="sa">Senha atual</label><input id="sa" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="sb">Nova senha</label><input id="sb" type="password" autocomplete="new-password" minlength="8" required><span class="hint">Mínimo de 8 caracteres.</span></div>
      <div class="field"><label for="sc">Repita a nova senha</label><input id="sc" type="password" autocomplete="new-password" required></div>
      <button class="btn primary block lg" type="submit">Salvar nova senha</button>
      ${voluntaria ? '<button class="btn block" type="button" id="b-voltar">Voltar sem alterar</button>' : ''}
    </div></form></div>`;
  $('#b-voltar')?.addEventListener('click', () => iniciar());
  $('#sa').focus();
  $('#f-troca').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('#sb').value !== $('#sc').value) return telaTrocarSenha('As senhas novas não são iguais.', voluntaria);
    try { await post('/auth/trocar-senha', { atual: $('#sa').value, nova: $('#sb').value }); sessao.usuario.deve_trocar_senha = false; toast('Senha alterada.', 'ok'); iniciar(); }
    catch (err) { telaTrocarSenha(err.message, voluntaria); }
  });
}

sessao.onAuth = (e) => {
  if (e.codigo === 'TROCAR_SENHA') return telaTrocarSenha();
  sessao.usuario = null; telaLogin('Sua sessão expirou. Entre novamente.');
};

async function iniciar() {
  if (!sessao.usuario) {
    try { sessao.usuario = (await get('/auth/eu')).usuario; } catch { return telaLogin(); }
  }
  if (sessao.usuario.deve_trocar_senha) return telaTrocarSenha();
  try { sessao.config = await get('/config'); } catch (e) { return erro(e); }
  const rotas = ROTAS.filter((r) => pode(r.min));
  app.innerHTML = `<header class="topbar"><div class="topbar-in">
      <a class="logo" href="#/painel">Capricho</a>
      <nav class="nav" aria-label="Principal">${rotas.map((r) => `<a href="#/${r.id}" data-rota="${r.id}">${r.nome}</a>`).join('')}</nav>
      <div class="who"><div class="nm">${esc(sessao.usuario.nome)}<small>${PAPEL[sessao.usuario.papel]}</small></div>
        <button id="b-senha" title="Trocar senha">Senha</button><button id="b-sair">Sair</button></div>
    </div></header><main id="page" tabindex="-1"></main>`;
  $('#b-sair').addEventListener('click', async () => { try { await post('/auth/logout'); } catch { /* ignora */ } sessao.usuario = null; telaLogin(); });
  $('#b-senha').addEventListener('click', () => telaTrocarSenha('', true));
  window.addEventListener('hashchange', rotear);
  rotear();
}

async function rotear() {
  const page = $('#page'); if (!page) return;
  const [caminho, query = ''] = (location.hash.slice(2) || 'painel').split('?');
  const [id, ...resto] = caminho.split('/');
  const rota = ROTAS.find((r) => r.id === id && pode(r.min));
  if (!rota) { location.hash = '#/painel'; return; }
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.rota === rota.id));
  document.title = `${rota.nome} · Capricho`;
  paginaAtual?.destruir?.(); paginaAtual = null;
  carregando(page);
  try {
    const mod = await import(rota.mod + '?v=1');
    const ctx = { params: resto, query: new URLSearchParams(query) };
    paginaAtual = (await mod.render(page, ctx)) || null;
    window.scrollTo(0, 0);
  } catch (e) { if (e.codigo !== 'LOGIN' && e.codigo !== 'TROCAR_SENHA') { page.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; } }
}

iniciar();

// Permite instalar como app no celular (só funciona em https:// ou localhost)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/admin/sw.js').catch(() => {});
}
