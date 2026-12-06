import { $, $$, esc, fmtData, get, post, put, toast, erro, modal, fecharModal, sessao } from '../core.js';

const PAPEIS = { admin: 'Administrador', gerente: 'Gerente', caixa: 'Caixa' };
const DESC = { admin: 'Tudo, incluindo usuários, configurações e backups.', gerente: 'Produtos, estoque, etiquetas, financeiro, cancelamentos e devoluções.', caixa: 'Só registra vendas e consulta peças. Não vê custos nem lucro.' };

export async function render(root) {
  const carregar = async () => {
    const us = await get('/usuarios');
    root.innerHTML = `<div class="page-head"><h1>Usuários</h1><button class="btn primary" id="b-novo">Novo usuário</button></div>
      <div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Perfil</th><th>Situação</th><th></th></tr></thead><tbody>
      ${us.map((u) => `<tr><td><b>${esc(u.nome)}</b>${u.id === sessao.usuario.id ? ' <span class="badge info">você</span>' : ''}</td><td class="mono">${esc(u.login)}</td><td>${PAPEIS[u.papel]}</td>
      <td>${u.ativo ? '<span class="badge ok">Ativo</span>' : '<span class="badge off">Desativado</span>'}${u.deve_trocar_senha ? ' <span class="badge warn">Trocar senha</span>' : ''}</td>
      <td class="right nowrap"><button class="btn sm" data-e="${u.id}">Editar</button> <button class="btn sm" data-s="${u.id}">Nova senha</button></td></tr>`).join('')}</tbody></table></div>
      <div class="card" style="margin-top:18px"><h2>O que cada perfil pode fazer</h2><div class="stack">${Object.entries(DESC).map(([k, d]) => `<div><b>${PAPEIS[k]}:</b> <span class="muted">${d}</span></div>`).join('')}</div></div>`;
    $('#b-novo', root).addEventListener('click', () => formUsuario(null, carregar));
    $$('[data-e]', root).forEach((b) => b.addEventListener('click', () => formUsuario(us.find((u) => u.id === Number(b.dataset.e)), carregar)));
    $$('[data-s]', root).forEach((b) => b.addEventListener('click', () => novaSenha(us.find((u) => u.id === Number(b.dataset.s)))));
  };
  await carregar();
}

function formUsuario(u, recarregar) {
  const ov = modal({ titulo: u ? 'Editar usuário' : 'Novo usuário', corpo: `<div class="form-grid">
    <div class="field span-all"><label for="u-n">Nome *</label><input id="u-n" type="text" maxlength="80" value="${esc(u?.nome || '')}"></div>
    ${u ? '' : '<div class="field"><label for="u-l">Login *</label><input id="u-l" type="text" maxlength="40" autocapitalize="none" placeholder="ex.: maria"></div><div class="field"><label for="u-s">Senha inicial *</label><input id="u-s" type="text" autocomplete="off" placeholder="mín. 8 caracteres"><span class="hint">A pessoa troca no primeiro acesso.</span></div>'}
    <div class="field"><label for="u-p">Perfil *</label><select id="u-p">${Object.entries(PAPEIS).map(([k, n]) => `<option value="${k}" ${u?.papel === k ? 'selected' : (!u && k === 'caixa' ? 'selected' : '')}>${n}</option>`).join('')}</select></div>
    ${u ? `<label class="check"><input type="checkbox" id="u-a" ${u.ativo ? 'checked' : ''}> Usuário ativo</label>` : ''}</div>`,
    rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="u-ok">Salvar</button>' });
  $('#u-ok', ov).addEventListener('click', async () => {
    try {
      if (u) await put(`/usuarios/${u.id}`, { nome: $('#u-n', ov).value, papel: $('#u-p', ov).value, ativo: $('#u-a', ov).checked });
      else await post('/usuarios', { nome: $('#u-n', ov).value, login: $('#u-l', ov).value, senha: $('#u-s', ov).value, papel: $('#u-p', ov).value });
      fecharModal(); toast('Usuário salvo.', 'ok'); recarregar();
    } catch (e) { erro(e); }
  });
}

function novaSenha(u) {
  const ov = modal({ titulo: `Nova senha · ${u.nome}`, corpo: '<div class="field"><label for="n-s">Senha provisória *</label><input id="n-s" type="text" autocomplete="off" placeholder="mín. 8 caracteres"><span class="hint">A pessoa será obrigada a trocá-la no próximo acesso e será desconectada agora.</span></div>',
    rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="n-ok">Definir senha</button>' });
  $('#n-ok', ov).addEventListener('click', async () => { try { await post(`/usuarios/${u.id}/senha`, { nova: $('#n-s', ov).value }); fecharModal(); toast('Senha redefinida.', 'ok'); } catch (e) { erro(e); } });
}
