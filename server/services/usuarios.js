const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { AppError } = require('../errors');
const { agora, toStr } = require('../util');

const PAPEIS = ['admin', 'gerente', 'caixa'];
const NIVEL = { caixa: 1, gerente: 2, admin: 3 };
const DUMMY_HASH = bcrypt.hashSync('capricho-dummy', 10);

function validarSenha(s) {
  if (typeof s !== 'string' || s.length < 8) throw new AppError(400, 'A senha deve ter pelo menos 8 caracteres.');
  if (s.length > 72) throw new AppError(400, 'A senha deve ter no máximo 72 caracteres.');
}

module.exports = (db, base, { sessaoHoras = 12 } = {}) => {
  const { audit } = base;
  const pub = (u) => u && { id: u.id, nome: u.nome, login: u.login, papel: u.papel, ativo: !!u.ativo, deve_trocar_senha: !!u.deve_trocar_senha, criado_em: u.criado_em };
  const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

  async function criar({ nome, login, senha, papel, deve_trocar_senha = true }, actor) {
    nome = toStr(nome, 'Nome', { obrigatorio: true, max: 80 });
    login = toStr(login, 'Login', { obrigatorio: true, max: 40 });
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(login)) throw new AppError(400, 'O login deve ter 3 a 40 caracteres (letras, números, ponto, hífen ou sublinhado).');
    if (!PAPEIS.includes(papel)) throw new AppError(400, 'Perfil inválido.');
    validarSenha(senha);
    if (db.prepare('SELECT 1 FROM usuarios WHERE login = ?').get(login)) throw new AppError(409, 'Já existe um usuário com este login.');
    const hash = await bcrypt.hash(senha, 10);
    const id = Number(db.prepare('INSERT INTO usuarios (nome, login, senha_hash, papel, deve_trocar_senha, criado_em) VALUES (?,?,?,?,?,?)')
      .run(nome, login, hash, papel, deve_trocar_senha ? 1 : 0, agora()).lastInsertRowid);
    audit(actor, 'usuario.criar', 'usuario', id, { login, papel });
    return id;
  }

  async function autenticar(login, senha) {
    const u = db.prepare('SELECT * FROM usuarios WHERE login = ?').get(String(login || '').trim());
    const ok = await bcrypt.compare(String(senha || ''), u ? u.senha_hash : DUMMY_HASH);
    if (!u || !ok || !u.ativo) return null;
    return u;
  }

  function abrirSessao(usuario_id) {
    const token = crypto.randomBytes(32).toString('hex');
    const exp = new Date(Date.now() + sessaoHoras * 3600 * 1000).toISOString();
    db.prepare('INSERT INTO sessoes (token_hash, usuario_id, criado_em, expira_em) VALUES (?,?,?,?)').run(hashToken(token), usuario_id, agora(), exp);
    db.prepare('DELETE FROM sessoes WHERE expira_em < ?').run(agora());
    return token;
  }

  const fecharSessao = (token) => db.prepare('DELETE FROM sessoes WHERE token_hash = ?').run(hashToken(token));

  function usuarioPorToken(token) {
    if (!token) return null;
    return db.prepare(
      `SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.token_hash = ? AND s.expira_em > ? AND u.ativo = 1`
    ).get(hashToken(token), agora()) || null;
  }

  async function trocarSenha(user, atual, nova) {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(user.id);
    if (!(await bcrypt.compare(String(atual || ''), u.senha_hash))) throw new AppError(400, 'A senha atual está incorreta.');
    validarSenha(nova);
    if (nova === atual) throw new AppError(400, 'A nova senha deve ser diferente da atual.');
    db.prepare('UPDATE usuarios SET senha_hash = ?, deve_trocar_senha = 0 WHERE id = ?').run(await bcrypt.hash(nova, 10), u.id);
    audit(user, 'usuario.trocar_senha', 'usuario', u.id, null);
  }

  async function redefinirSenha(id, nova, actor) {
    validarSenha(nova);
    const r = db.prepare('UPDATE usuarios SET senha_hash = ?, deve_trocar_senha = 1 WHERE id = ?').run(await bcrypt.hash(nova, 10), id);
    if (!r.changes) throw new AppError(404, 'Usuário não encontrado.');
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);
    audit(actor, 'usuario.redefinir_senha', 'usuario', id, null);
  }

  function editar(id, d, actor) {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
    if (!u) throw new AppError(404, 'Usuário não encontrado.');
    const papel = d.papel !== undefined ? d.papel : u.papel;
    const ativo = d.ativo !== undefined ? (d.ativo ? 1 : 0) : u.ativo;
    const nome = d.nome !== undefined ? toStr(d.nome, 'Nome', { obrigatorio: true, max: 80 }) : u.nome;
    if (!PAPEIS.includes(papel)) throw new AppError(400, 'Perfil inválido.');
    if (u.id === actor.id && (!ativo || papel !== u.papel)) throw new AppError(400, 'Você não pode desativar nem alterar o perfil da própria conta.');
    if ((u.papel === 'admin' && u.ativo) && (papel !== 'admin' || !ativo)) {
      const outros = db.prepare("SELECT COUNT(*) c FROM usuarios WHERE papel='admin' AND ativo=1 AND id<>?").get(id).c;
      if (!outros) throw new AppError(400, 'É necessário manter ao menos um administrador ativo.');
    }
    db.prepare('UPDATE usuarios SET nome=?, papel=?, ativo=? WHERE id=?').run(nome, papel, ativo, id);
    if (!ativo) db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);
    audit(actor, 'usuario.editar', 'usuario', id, { papel, ativo });
  }

  const listar = () => db.prepare('SELECT * FROM usuarios ORDER BY ativo DESC, nome').all().map(pub);

  // Primeiro uso: cria o administrador inicial
  async function garantirAdmin(env) {
    if (db.prepare('SELECT 1 FROM usuarios').get()) return null;
    const senha = env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const login = env.ADMIN_LOGIN || 'admin';
    await criar({ nome: 'Administrador', login, senha, papel: 'admin', deve_trocar_senha: true }, null);
    return { login, senha, gerada: !env.ADMIN_PASSWORD };
  }

  return { NIVEL, PAPEIS, pub, criar, autenticar, abrirSessao, fecharSessao, usuarioPorToken, trocarSenha, redefinirSenha, editar, listar, garantirAdmin };
};
