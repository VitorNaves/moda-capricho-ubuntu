import { $, $$, esc, fmtData, get, post, put, toast, erro, sessao } from '../core.js';

const kb = (n) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export async function render(root) {
  const c = sessao.config.config;
  const bks = await get('/backups');
  root.innerHTML = `<div class="page-head"><h1>Configurações</h1></div>
    <form id="f" class="card" novalidate><h2>Loja e vitrine</h2><div class="form-grid">
      <div class="field"><label for="c-w">WhatsApp da loja</label><input id="c-w" type="text" inputmode="tel" placeholder="61999998888" value="${esc(c.whatsapp)}"><span class="hint">DDD + número. É o destino padrão dos botões de compra da vitrine.</span></div>
      <div class="field span-all"><label for="c-m">Mensagem inicial do WhatsApp</label><input id="c-m" type="text" maxlength="200" value="${esc(c.mensagem_whatsapp)}"><span class="hint">O nome do produto, tamanho e cor são acrescentados automaticamente.</span></div></div>
      <h2 style="margin-top:24px">Estoque e caixa</h2><div class="form-grid">
      <div class="field"><label for="c-e">Estoque mínimo padrão</label><input id="c-e" type="number" min="0" value="${esc(c.estoque_minimo_padrao)}"><span class="hint">Vale para novas variações; gera o alerta de estoque baixo.</span></div>
      <div class="field"><label for="c-d">Desconto máximo do caixa (%)</label><input id="c-d" type="number" min="0" max="100" value="${esc(c.desconto_max_caixa_pct)}"><span class="hint">Acima disso, só gerente ou administrador.</span></div></div>
      <h2 style="margin-top:24px">Taxas de cartão (opcional)</h2><div class="form-grid">
      <div class="field"><label for="c-tc">Crédito (%)</label><input id="c-tc" type="text" inputmode="decimal" value="${esc(c.taxa_credito_pct)}"></div>
      <div class="field"><label for="c-td">Débito (%)</label><input id="c-td" type="text" inputmode="decimal" value="${esc(c.taxa_debito_pct)}"></div>
      <p class="hint span-all">Se preencher, o sistema desconta essas taxas automaticamente no lucro líquido. Nesse caso, <b>não</b> registre também "Taxas de cartão" como despesa, para não contar duas vezes.</p></div>
      <h2 style="margin-top:24px">Etiquetas</h2><div class="form-grid"><div class="field"><label for="c-lw">Largura (mm)</label><input id="c-lw" type="number" min="20" max="200" value="${esc(c.etiqueta_largura_mm)}"></div><div class="field"><label for="c-lh">Altura (mm)</label><input id="c-lh" type="number" min="15" max="200" value="${esc(c.etiqueta_altura_mm)}"></div></div>
      <div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn primary" type="submit">Salvar configurações</button></div></form>
    <div class="card"><div class="row" style="justify-content:space-between"><div><h2 style="margin:0">Backups</h2><p class="small muted">O sistema cria um backup por dia automaticamente e guarda os 30 mais recentes. Baixe uma cópia e guarde fora do computador (pen drive ou nuvem).</p></div><button class="btn primary" id="b-bk">Criar backup agora</button></div>
      <div id="bks" style="margin-top:14px"></div></div>`;
  const listar = (rows) => { $('#bks', root).innerHTML = rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Arquivo</th><th>Criado em</th><th class="num">Tamanho</th><th></th></tr></thead><tbody>${rows.slice(0, 15).map((b) => `<tr><td class="mono small">${esc(b.nome)}</td><td>${fmtData(b.criado_em)}</td><td class="num">${kb(b.tamanho)}</td><td class="right"><a class="btn sm" href="/api/backups/${encodeURIComponent(b.nome)}" download>Baixar</a></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum backup ainda.</div>'; };
  listar(bks);
  $('#b-bk', root).addEventListener('click', async () => { try { await post('/backups'); toast('Backup criado.', 'ok'); listar(await get('/backups')); } catch (e) { erro(e); } });
  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await put('/config', { whatsapp: $('#c-w').value, mensagem_whatsapp: $('#c-m').value, estoque_minimo_padrao: Number($('#c-e').value), desconto_max_caixa_pct: Number($('#c-d').value), taxa_credito_pct: $('#c-tc').value, taxa_debito_pct: $('#c-td').value, etiqueta_largura_mm: Number($('#c-lw').value), etiqueta_altura_mm: Number($('#c-lh').value) });
      sessao.config.config = r.config; toast('Configurações salvas.', 'ok');
    } catch (er) { erro(er); }
  });
}
