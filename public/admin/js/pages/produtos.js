import { $, $$, esc, brl, fmtData, get, post, put, del, api, qs, toast, erro, modal, fecharModal, confirmar, parseMoney, moneyInput, pode, thumb, badgeEstoque, debounce, carregando } from '../core.js';

const TAMANHOS = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'Único'];
const CORES = ['Preto', 'Branco', 'Azul', 'Vermelho', 'Rosa', 'Verde', 'Bege', 'Cinza', 'Marrom', 'Amarelo'];

export async function render(root, { params }) {
  if (params[0] === 'novo') return pode('gerente') ? novo(root) : (location.hash = '#/produtos');
  if (params[0]) return detalhe(root, Number(params[0]));
  return lista(root);
}

// ───────────────────────── LISTA ─────────────────────────
async function lista(root) {
  const cats = await get('/categorias');
  root.innerHTML = `<div class="page-head"><h1>Produtos</h1>${pode('gerente') ? '<a class="btn primary" href="#/produtos/novo">Cadastrar produto</a>' : ''}</div>
    <div class="filters">
      <div class="field wide"><label for="fb">Buscar</label><input id="fb" type="search" placeholder="Nome, marca ou código"></div>
      <div class="field"><label for="fc">Categoria</label><select id="fc"><option value="">Todas</option>${cats.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
      <div class="field"><label for="fs">Situação</label><select id="fs"><option value="ativo">Ativos</option><option value="inativo">Desativados</option><option value="">Todos</option></select></div>
    </div><div id="res"></div>`;
  const res = $('#res', root);
  const carregar = async () => {
    const rows = await get('/produtos' + qs({ busca: $('#fb').value.trim(), categoria_id: $('#fc').value, status: $('#fs').value }));
    const g = pode('gerente');
    res.innerHTML = rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Produto</th><th>Categoria</th><th class="num">Preço</th>${g ? '<th class="num">Custo</th>' : ''}<th class="num">Estoque</th><th>Vitrine</th><th>Situação</th></tr></thead><tbody>
      ${rows.map((p) => `<tr class="click" data-id="${p.id}"><td><div class="prod-cell">${thumb(p.foto, p.nome)}<div><b>${esc(p.nome)}</b><div class="small muted">${esc(p.marca || '')} ${p.n_variacoes} variação(ões)</div></div></div></td>
      <td>${esc(p.categoria_nome)}</td><td class="num">${brl(p.preco_cents)}</td>${g ? `<td class="num">${brl(p.custo_cents)}</td>` : ''}<td class="num">${p.estoque_total}</td>
      <td>${p.publicado ? '<span class="badge info">Publicado</span>' : '<span class="badge off">Oculto</span>'}</td>
      <td>${p.ativo ? '<span class="badge ok">Ativo</span>' : '<span class="badge off">Desativado</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="card empty"><b>Nenhum produto encontrado</b>${g ? 'Cadastre o primeiro produto para começar.' : 'Ajuste os filtros.'}</div>`;
    $$('tr.click', res).forEach((tr) => tr.addEventListener('click', () => { location.hash = `#/produtos/${tr.dataset.id}`; }));
  };
  const rec = debounce(() => carregar().catch(erro));
  $('#fb').addEventListener('input', rec); $('#fc').addEventListener('change', rec); $('#fs').addEventListener('change', rec);
  await carregar();
}

// ───────────────────────── FORMULÁRIO (compartilhado) ─────────────────────────
function htmlForm(p, cats) {
  return `<div class="form-grid">
    <div class="field span-all"><label for="p-nome">Nome do produto *</label><input id="p-nome" type="text" maxlength="120" value="${esc(p.nome || '')}" required></div>
    <div class="field"><label for="p-cat">Categoria *</label><div class="row gap-s"><select id="p-cat" class="grow">${p.categoria_id ? '' : '<option value="">Selecione a categoria…</option>'}${cats.map((c) => `<option value="${c.id}" ${c.id === p.categoria_id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select><button type="button" class="btn sm" id="p-nova-cat">+ Nova</button></div></div>
    <div class="field"><label for="p-tipo">Tipo de roupa</label><input id="p-tipo" type="text" maxlength="60" placeholder="Ex.: Regata, Cropped, Social" value="${esc(p.tipo || '')}"></div>
    <div class="field"><label for="p-marca">Marca</label><input id="p-marca" type="text" maxlength="60" value="${esc(p.marca || '')}"></div>
    <div class="field"><label for="p-custo">Preço de custo (R$) *</label><input id="p-custo" type="text" inputmode="decimal" placeholder="0,00" value="${moneyInput(p.custo_cents)}"></div>
    <div class="field"><label for="p-preco">Preço de venda (R$) *</label><input id="p-preco" type="text" inputmode="decimal" placeholder="0,00" value="${moneyInput(p.preco_cents)}"><span class="hint" id="p-margem"></span></div>
    <div class="field span-all"><label for="p-desc">Descrição</label><textarea id="p-desc" maxlength="2000" placeholder="Tecido, caimento, modelagem, cuidados…">${esc(p.descricao || '')}</textarea></div>
    <div class="field span-all"><label for="p-link">Link de compra deste produto (opcional)</label><input id="p-link" type="url" placeholder="https://… (se vazio, usa o WhatsApp da loja)" value="${esc(p.link_compra || '')}"><span class="hint">Pode ser WhatsApp, Instagram ou outra página. Deixe vazio para usar o WhatsApp configurado em Configurações.</span></div>
    <label class="check span-all"><input type="checkbox" id="p-pub" ${p.publicado ? 'checked' : ''}> Mostrar este produto na vitrine pública</label>
  </div>`;
}

function ligarForm(root, cats, recarregarCats) {
  const margem = () => {
    const c = parseMoney($('#p-custo', root).value), v = parseMoney($('#p-preco', root).value);
    $('#p-margem', root).textContent = v > 0 && !isNaN(c) ? `Lucro por peça: ${brl(v - c)} (${Math.round(((v - c) / v) * 100)}% do preço)` : '';
  };
  $('#p-custo', root).addEventListener('input', margem); $('#p-preco', root).addEventListener('input', margem); margem();
  $('#p-nova-cat', root).addEventListener('click', () => {
    const ov = modal({ titulo: 'Nova categoria', corpo: '<div class="field"><label for="nc">Nome da categoria</label><input id="nc" type="text" maxlength="40"></div>',
      rodape: '<button class="btn" data-close>Cancelar</button><button class="btn primary" id="nc-ok">Criar</button>' });
    const ok = async () => {
      try { const c = await post('/categorias', { nome: $('#nc', ov).value }); fecharModal(); await recarregarCats(c.id); toast('Categoria criada.', 'ok'); } catch (e) { erro(e); }
    };
    $('#nc-ok', ov).addEventListener('click', ok); $('#nc', ov).addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
  });
}

function lerForm(root) {
  const custo = parseMoney($('#p-custo', root).value), preco = parseMoney($('#p-preco', root).value);
  const nome = $('#p-nome', root).value.trim();
  if (!nome) throw new Error('Informe o nome do produto.');
  if (!$('#p-cat', root).value) throw new Error('Selecione a categoria do produto.');
  if (isNaN(custo)) throw new Error('Informe o preço de custo (pode ser 0,00).');
  if (isNaN(preco) || preco <= 0) throw new Error('Informe o preço de venda.');
  return { nome, categoria_id: Number($('#p-cat', root).value), tipo: $('#p-tipo', root).value, marca: $('#p-marca', root).value, custo_cents: custo, preco_cents: preco,
    descricao: $('#p-desc', root).value, link_compra: $('#p-link', root).value.trim(), publicado: $('#p-pub', root).checked };
}

// ───────────────────────── CONSTRUTOR DE VARIAÇÕES ─────────────────────────
function construtor(box, existentes = []) {
  const st = { tams: new Set(), cores: [], qtd: {} };
  const ja = new Set(existentes.map((v) => `${v.tamanho.toLowerCase()}|${v.cor.toLowerCase()}`));
  box.innerHTML = `<div class="stack">
    <div><div class="lbl" style="margin-bottom:6px">Tamanhos</div><div class="chips" id="vb-tam"></div>
      <div class="row gap-s" style="margin-top:8px"><input id="vb-tam-x" type="text" maxlength="12" placeholder="Outro (ex.: 38, 40)" style="max-width:190px"><button type="button" class="btn sm" id="vb-tam-add">Adicionar</button></div></div>
    <div><div class="lbl" style="margin-bottom:6px">Cores</div><div class="chips" id="vb-cor"></div>
      <div class="row gap-s" style="margin-top:8px"><input id="vb-cor-x" type="text" maxlength="60" placeholder="Outra cor (separe várias por vírgula)" style="max-width:300px"><button type="button" class="btn sm" id="vb-cor-add">Adicionar</button></div></div>
    <div id="vb-grid"></div></div>`;
  const key = (t, c) => `${t}|${c}`;
  const norm = (s) => s.trim().replace(/\s+/g, ' ');
  const desenhar = () => {
    const todosT = [...new Set([...TAMANHOS, ...st.tams])];
    $('#vb-tam', box).innerHTML = todosT.map((t) => `<button type="button" class="chip" aria-pressed="${st.tams.has(t)}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
    const todasC = [...new Set([...CORES, ...st.cores])];
    $('#vb-cor', box).innerHTML = todasC.map((c) => `<button type="button" class="chip" aria-pressed="${st.cores.includes(c)}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    const tams = [...st.tams], combos = [];
    for (const t of tams) for (const c of st.cores) combos.push([t, c]);
    const grid = $('#vb-grid', box);
    if (!combos.length) { grid.innerHTML = '<p class="hint">Escolha ao menos um tamanho e uma cor para informar as quantidades de cada combinação.</p>'; return; }
    grid.innerHTML = `<div class="lbl" style="margin-bottom:6px">Quantidade de cada combinação (cada uma terá código e etiqueta próprios)</div><div class="tbl-wrap"><table><thead><tr><th>Tamanho</th><th>Cor</th><th class="num" style="width:130px">Quantidade</th></tr></thead><tbody>
      ${combos.map(([t, c]) => { const dup = ja.has(`${t.toLowerCase()}|${c.toLowerCase()}`); return `<tr><td>${esc(t)}</td><td>${esc(c)}</td><td class="num">${dup ? '<span class="badge warn">já existe</span>' : `<input type="number" min="0" max="100000" inputmode="numeric" data-k="${esc(key(t, c))}" value="${st.qtd[key(t, c)] ?? 1}" style="width:100px;text-align:right">`}</td></tr>`; }).join('')}</tbody></table></div>`;
    $$('input[data-k]', grid).forEach((i) => i.addEventListener('input', () => { st.qtd[i.dataset.k] = i.value; }));
  };
  box.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]'), c = e.target.closest('[data-c]');
    if (t) { st.tams.has(t.dataset.t) ? st.tams.delete(t.dataset.t) : st.tams.add(t.dataset.t); desenhar(); }
    if (c) { const i = st.cores.indexOf(c.dataset.c); i >= 0 ? st.cores.splice(i, 1) : st.cores.push(c.dataset.c); desenhar(); }
  });
  const addT = () => { const v = norm($('#vb-tam-x', box).value); if (v) v.split(',').map(norm).filter(Boolean).forEach((x) => st.tams.add(x)); $('#vb-tam-x', box).value = ''; desenhar(); };
  const addC = () => { const v = $('#vb-cor-x', box).value; v.split(',').map(norm).filter(Boolean).forEach((x) => { x = x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); if (!st.cores.some((y) => y.toLowerCase() === x.toLowerCase())) st.cores.push(x); }); $('#vb-cor-x', box).value = ''; desenhar(); };
  $('#vb-tam-add', box).addEventListener('click', addT); $('#vb-cor-add', box).addEventListener('click', addC);
  $('#vb-tam-x', box).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addT(); } });
  $('#vb-cor-x', box).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addC(); } });
  desenhar();
  return {
    obter() {
      const out = [];
      for (const t of st.tams) for (const c of st.cores) {
        if (ja.has(`${t.toLowerCase()}|${c.toLowerCase()}`)) continue;
        const q = Number(st.qtd[key(t, c)] ?? 1);
        if (!Number.isInteger(q) || q < 0) throw new Error(`Quantidade inválida em ${t} / ${c}.`);
        out.push({ tamanho: t, cor: c, qtd: q });
      }
      return out;
    },
  };
}

// ───────────────────────── FOTOS ─────────────────────────
async function redimensionar(file, max = 1400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não foi possível ler a imagem.')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Falha ao preparar a foto.'))), 'image/jpeg', 0.86));
  } finally { URL.revokeObjectURL(url); }
}
async function enviarFotos(produtoId, files) {
  let ult = null;
  for (const f of files) ult = await api('POST', `/produtos/${produtoId}/fotos`, await redimensionar(f), { raw: true, headers: { 'Content-Type': 'image/jpeg' } });
  return ult;
}

// ───────────────────────── NOVO ─────────────────────────
async function novo(root) {
  let cats = await get('/categorias');
  const fotos = [];
  root.innerHTML = `<div class="page-head"><h1>Cadastrar produto</h1><a class="btn" href="#/produtos">Voltar</a></div>
    <form id="f" class="stack" novalidate>
      <div class="card"><h2>Dados do produto</h2><div id="dados"></div></div>
      <div class="card"><h2>Fotos</h2><p class="hint" style="margin-bottom:10px">A primeira foto é a capa na vitrine. Você pode adicionar mais depois.</p><div class="fotos" id="fotos"></div><input type="file" id="arq" accept="image/jpeg,image/png,image/webp" multiple hidden></div>
      <div class="card"><h2>Tamanhos, cores e quantidades</h2><div id="vb"></div></div>
      <div class="row" style="justify-content:flex-end"><button class="btn primary lg" type="submit" id="salvar">Salvar e gerar etiquetas</button></div>
    </form>`;
  const dados = $('#dados', root);
  const lerRascunho = () => ({ nome: $('#p-nome', root).value, tipo: $('#p-tipo', root).value, marca: $('#p-marca', root).value, custo_cents: parseMoney($('#p-custo', root).value), preco_cents: parseMoney($('#p-preco', root).value), descricao: $('#p-desc', root).value, link_compra: $('#p-link', root).value, publicado: $('#p-pub', root).checked });
  const pintar = (rascunho) => {
    dados.innerHTML = htmlForm(rascunho, cats);
    ligarForm(root, cats, async (novaId) => { const keep = lerRascunho(); cats = await get('/categorias'); pintar({ ...keep, categoria_id: novaId }); });
  };
  pintar({ publicado: true });
  const vb = construtor($('#vb', root));
  const desenharFotos = () => {
    $('#fotos', root).innerHTML = fotos.map((f, i) => `<div class="foto ${i === 0 ? 'capa' : ''}"><img src="${f.url}" alt="Foto ${i + 1}">${i === 0 ? '<span class="tag">Capa</span>' : ''}<div class="acts"><button type="button" data-rm="${i}">Remover</button></div></div>`).join('') + '<button type="button" class="add-foto" id="add-foto">+ Adicionar fotos</button>';
    $('#add-foto', root).addEventListener('click', () => $('#arq', root).click());
    $$('[data-rm]', root).forEach((b) => b.addEventListener('click', () => { URL.revokeObjectURL(fotos[b.dataset.rm].url); fotos.splice(b.dataset.rm, 1); desenharFotos(); }));
  };
  desenharFotos();
  $('#arq', root).addEventListener('change', (e) => { for (const f of e.target.files) if (fotos.length < 8) fotos.push({ file: f, url: URL.createObjectURL(f) }); e.target.value = ''; desenharFotos(); });

  $('#f', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#salvar', root); btn.disabled = true;
    try {
      const d = lerForm(root); const variacoes = vb.obter();
      if (!variacoes.length) throw new Error('Escolha ao menos um tamanho e uma cor.');
      const r = await post('/produtos', { ...d, variacoes });
      if (fotos.length) { try { await enviarFotos(r.id, fotos.map((f) => f.file)); } catch (er) { toast('Produto salvo, mas houve erro nas fotos: ' + er.message, 'err'); } }
      fotos.forEach((f) => URL.revokeObjectURL(f.url));
      toast('Produto cadastrado.', 'ok');
      const lote = r.produto.variacoes.filter((v) => v.estoque > 0).map((v) => `${v.id}:${v.estoque}`).join(',');
      location.hash = lote ? `#/etiquetas?v=${lote}` : `#/produtos/${r.id}`;
    } catch (er) { erro(er); btn.disabled = false; }
  });
}

// ───────────────────────── DETALHE / EDIÇÃO ─────────────────────────
async function detalhe(root, id) {
  const g = pode('gerente');
  const [p, cats] = await Promise.all([get(`/produtos/${id}`), get('/categorias')]);
  const desenhar = (p) => {
    root.innerHTML = `<div class="page-head"><div><h1>${esc(p.nome)}</h1><div class="row gap-s" style="margin-top:6px">${p.ativo ? '<span class="badge ok">Ativo</span>' : '<span class="badge off">Desativado</span>'}${p.publicado ? '<span class="badge info">Na vitrine</span>' : '<span class="badge off">Oculto da vitrine</span>'}<span class="small muted">${esc(p.categoria_nome)} · cadastrado em ${fmtData(p.criado_em)}</span></div></div><a class="btn" href="#/produtos">Voltar</a></div>
      ${g ? `<form id="f" class="card" novalidate><h2>Dados do produto</h2><div id="dados"></div>
        <div class="row" style="margin-top:16px;justify-content:space-between"><button type="button" class="btn ${p.ativo ? 'danger' : ''}" id="b-ativo">${p.ativo ? 'Desativar produto' : 'Reativar produto'}</button><button class="btn primary" type="submit">Salvar alterações</button></div></form>
        <div class="card"><h2>Fotos</h2><div class="fotos" id="fotos"></div><input type="file" id="arq" accept="image/jpeg,image/png,image/webp" multiple hidden></div>`
        : `<div class="card"><div class="form-grid"><div><div class="lbl">Preço</div><b>${brl(p.preco_cents)}</b></div><div><div class="lbl">Marca</div>${esc(p.marca || '—')}</div><div class="span-all"><div class="lbl">Descrição</div>${esc(p.descricao || '—')}</div></div></div>`}
      <div class="card"><h2>Variações e estoque</h2>
        <div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Tamanho</th><th>Cor</th><th class="num">Estoque</th><th>Situação</th>${g ? '<th></th>' : ''}</tr></thead><tbody>
        ${p.variacoes.map((v) => `<tr><td class="mono">${esc(v.sku)}</td><td>${esc(v.tamanho)}</td><td>${esc(v.cor)}</td><td class="num"><b>${v.estoque}</b></td>
          <td>${v.ativo ? badgeEstoque(v) : '<span class="badge off">Desativada</span>'}</td>
          ${g ? `<td class="right nowrap"><a class="btn sm" href="#/etiquetas?v=${v.id}:${Math.max(v.estoque, 1)}">Etiqueta</a> <a class="btn sm" href="#/estoque?busca=${esc(v.sku)}">Movimentar</a> <button class="btn sm" data-tog="${v.id}" data-ativo="${v.ativo}">${v.ativo ? 'Desativar' : 'Reativar'}</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
        ${g ? '<h3 style="margin-top:22px">Adicionar tamanhos ou cores</h3><div id="vb"></div><div class="row" style="margin-top:12px"><button class="btn primary" id="b-addvar">Adicionar variações</button></div>' : ''}
      </div>`;
    if (!g) return;
    const dados = $('#dados', root);
    const pintar = (pp) => { dados.innerHTML = htmlForm(pp, cats); ligarForm(root, cats, async (cid) => { const keep = lerForm(root); cats.splice(0, cats.length, ...(await get('/categorias'))); pintar({ ...keep, categoria_id: cid }); }); };
    pintar(p);
    $('#f', root).addEventListener('submit', async (e) => { e.preventDefault(); try { const r = await put(`/produtos/${id}`, lerForm(root)); toast('Produto atualizado.', 'ok'); desenhar(r); } catch (er) { erro(er); } });
    $('#b-ativo', root).addEventListener('click', async () => {
      if (p.ativo && !(await confirmar('Desativar este produto? Ele sai da vitrine e não poderá ser vendido, mas o histórico é mantido.', { ok: 'Desativar', perigo: true }))) return;
      try { desenhar(await put(`/produtos/${id}`, { ativo: !p.ativo })); toast(p.ativo ? 'Produto desativado.' : 'Produto reativado.', 'ok'); } catch (er) { erro(er); }
    });
    const fotosBox = $('#fotos', root);
    const pintarFotos = (pp) => {
      fotosBox.innerHTML = pp.fotos.map((f, i) => `<div class="foto ${i === 0 ? 'capa' : ''}"><img src="/uploads/${esc(f.arquivo)}" alt="Foto ${i + 1} de ${esc(pp.nome)}">${i === 0 ? '<span class="tag">Capa</span>' : ''}<div class="acts">${i ? `<button data-capa="${f.id}">Capa</button>` : ''}<button data-rmf="${f.id}">Excluir</button></div></div>`).join('') + '<button type="button" class="add-foto" id="add-foto">+ Adicionar fotos</button>';
      $('#add-foto', root).addEventListener('click', () => $('#arq', root).click());
      $$('[data-capa]', root).forEach((b) => b.addEventListener('click', async () => { try { p.fotos = (await post(`/produtos/${id}/fotos/${b.dataset.capa}/capa`)).fotos; pintarFotos(p); } catch (er) { erro(er); } }));
      $$('[data-rmf]', root).forEach((b) => b.addEventListener('click', async () => { if (!(await confirmar('Excluir esta foto?', { ok: 'Excluir', perigo: true }))) return; try { p.fotos = (await del(`/produtos/${id}/fotos/${b.dataset.rmf}`)).fotos; pintarFotos(p); } catch (er) { erro(er); } }));
    };
    pintarFotos(p);
    $('#arq', root).addEventListener('change', async (e) => {
      const files = [...e.target.files]; e.target.value = '';
      try { toast('Enviando fotos…'); const r = await enviarFotos(id, files); p.fotos = r.fotos; pintarFotos(p); toast('Fotos salvas.', 'ok'); } catch (er) { erro(er); }
    });
    $$('[data-tog]', root).forEach((b) => b.addEventListener('click', async () => { try { await put(`/variacoes/${b.dataset.tog}`, { ativo: b.dataset.ativo !== '1' }); desenhar(await get(`/produtos/${id}`)); } catch (er) { erro(er); } }));
    const vb = construtor($('#vb', root), p.variacoes);
    $('#b-addvar', root).addEventListener('click', async () => {
      try { const v = vb.obter(); if (!v.length) throw new Error('Escolha tamanhos e cores novos para adicionar.'); const r = await post(`/produtos/${id}/variacoes`, { variacoes: v }); toast('Variações adicionadas.', 'ok');
        const lote = r.produto.variacoes.filter((x) => r.ids.includes(x.id) && x.estoque > 0).map((x) => `${x.id}:${x.estoque}`).join(',');
        if (lote) location.hash = `#/etiquetas?v=${lote}`; else desenhar(r.produto); } catch (er) { erro(er); }
    });
  };
  desenhar(p);
}
