const { agora } = require('../util');

module.exports = (db) => {
  const getConfig = () => {
    const out = {};
    for (const r of db.prepare('SELECT chave, valor FROM configuracoes').all()) out[r.chave] = r.valor;
    return out;
  };
  const setConfig = (chave, valor) =>
    db.prepare('INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor').run(chave, String(valor));

  const audit = (user, acao, entidade, entidadeId, detalhes) => {
    db.prepare(
      'INSERT INTO auditoria (usuario_id, usuario_nome, acao, entidade, entidade_id, detalhes, criado_em) VALUES (?,?,?,?,?,?,?)'
    ).run(user?.id ?? null, user?.nome ?? null, acao, entidade ?? null, entidadeId ?? null,
      detalhes == null ? null : (typeof detalhes === 'string' ? detalhes : JSON.stringify(detalhes)), agora());
  };

  return { getConfig, setConfig, audit };
};
