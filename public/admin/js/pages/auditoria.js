import { $, $$, esc, fmtData, get, qs, erro, hoje, addDias, debounce } from '../core.js';

const ACOES = { 'login': 'Entrou no sistema', 'login.falha': 'Tentativa de login falhou', 'venda.criar': 'Venda registrada', 'venda.cancelar': 'Venda cancelada', 'venda.devolver': 'Devolução registrada',
  'estoque.entrada': 'Entrada de estoque', 'estoque.ajuste': 'Ajuste de estoque', 'produto.criar': 'Produto cadastrado', 'produto.editar': 'Produto alterado', 'produto.foto_adicionar': 'Foto adicionada', 'produto.foto_remover': 'Foto removida',
  'variacoes.criar': 'Variações criadas', 'variacao.editar': 'Variação alterada', 'etiqueta.imprimir': 'Etiquetas impressas', 'despesa.criar': 'Despesa registrada', 'despesa.remover': 'Despesa removida',
  'usuario.criar': 'Usuário criado', 'usuario.editar': 'Usuário alterado', 'usuario.trocar_senha': 'Senha alterada', 'usuario.redefinir_senha': 'Senha redefinida', 'config.alterar': 'Configuração alterada', 'categoria.criar': 'Categoria criada', 'backup.criar': 'Backup criado', 'backup.baixar': 'Backup baixado' };
const GRUPOS = [['', 'Tudo'], ['venda', 'Vendas'], ['estoque', 'Estoque'], ['produto', 'Produtos'], ['etiqueta', 'Etiquetas'], ['despesa', 'Despesas'], ['usuario', 'Usuários'], ['login', 'Acessos'], ['config', 'Configurações'], ['backup', 'Backups']];

export async function render(root) {
  root.innerHTML = `<div class="page-head"><h1>Histórico de operações</h1></div>
    <div class="filters"><div class="field"><label for="ag">Tipo</label><select id="ag">${GRUPOS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
    <div class="field"><label for="ad">De</label><input id="ad" type="date" value="${addDias(hoje(), -7)}"></div><div class="field"><label for="aa">Até</label><input id="aa" type="date" value="${hoje()}"></div></div><div id="res"></div>`;
  const carregar = async () => {
    const rows = await get('/auditoria' + qs({ acao: $('#ag').value, de: $('#ad').value, ate: $('#aa').value, limite: 500 }));
    $('#res', root).innerHTML = rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>Operação</th><th>Detalhes</th></tr></thead><tbody>
      ${rows.map((a) => `<tr><td class="nowrap">${fmtData(a.criado_em)}</td><td>${esc(a.usuario_nome || '—')}</td><td><b>${esc(ACOES[a.acao] || a.acao)}</b>${a.entidade_id ? `<div class="small muted">${esc(a.entidade)} #${a.entidade_id}</div>` : ''}</td><td class="small muted" style="max-width:420px;word-break:break-word">${esc(a.detalhes || '')}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty"><b>Nada registrado neste período</b></div>';
  };
  const rec = debounce(() => carregar().catch(erro), 200);
  $$('.filters select,.filters input', root).forEach((e) => e.addEventListener('change', rec));
  await carregar();
}
