import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export class Erro extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export function exigir(condicao, mensagem, status = 400) {
  if (!condicao) throw new Erro(status, mensagem);
}

export const sha256 = (v) => createHash('sha256').update(v).digest('hex');
export const hmac = (chave, v) => createHmac('sha256', chave).update(v).digest('hex');
export const novoToken = () => randomBytes(32).toString('base64url');

export function hashSenha(senha) {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${scryptSync(senha, sal, 64).toString('hex')}`;
}

export function conferirSenha(senha, guardado) {
  const [, sal, chave] = String(guardado).split('$');
  if (!sal || !chave) return false;
  return timingSafeEqual(scryptSync(String(senha), Buffer.from(sal, 'hex'), 64), Buffer.from(chave, 'hex'));
}

export function validarSenha(senha) {
  exigir(typeof senha === 'string' && senha.length >= 8 && senha.length <= 128, 'A senha deve ter pelo menos 8 caracteres.');
  return senha;
}

export function cifrar(chave, texto, contexto) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  c.setAAD(Buffer.from(contexto));
  const corpo = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corpo]);
}

export function decifrar(chave, dados, contexto) {
  const b = Buffer.from(dados);
  const d = createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12));
  d.setAAD(Buffer.from(contexto));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export function texto(valor, campo, { max = 120, opcional = false } = {}) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  exigir(opcional || t.length > 0, `Informe o campo "${campo}".`);
  exigir(t.length <= max, `O campo "${campo}" aceita até ${max} caracteres.`);
  return t;
}

export function inteiro(valor, campo, { min = 0, max = 1e9, opcional = false } = {}) {
  if (opcional && (valor === undefined || valor === null || valor === '')) return null;
  const n = Number(valor);
  exigir(Number.isInteger(n) && n >= min && n <= max, `Valor inválido em "${campo}".`);
  return n;
}

export function dataISO(valor, campo, { opcional = false } = {}) {
  if (opcional && !valor) return null;
  exigir(/^\d{4}-\d{2}-\d{2}$/.test(valor ?? '') && !Number.isNaN(Date.parse(valor)), `Data inválida em "${campo}".`);
  return valor;
}

export function criarLimitador() {
  const mapa = new Map();
  return (chave, max, janela = 60000) => {
    const agora = Date.now();
    if (mapa.size > 5000) for (const [k, v] of mapa) if (v.fim <= agora) mapa.delete(k);
    let r = mapa.get(chave);
    if (!r || r.fim <= agora) mapa.set(chave, (r = { n: 0, fim: agora + janela }));
    exigir(++r.n <= max, 'Muitas tentativas. Aguarde um minuto e tente novamente.', 429);
  };
}

export function lerCookie(req, nome) {
  const par = (req.headers.cookie ?? '').split(';').map((p) => p.trim()).find((p) => p.startsWith(`${nome}=`));
  return par ? par.slice(nome.length + 1) : null;
}

export function cabecalhos(req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(), microphone=()'
  });
  const origem = req.headers.origin;
  if (origem && !['GET', 'HEAD'].includes(req.method)) {
    let host = null;
    try { host = new URL(origem).host; } catch { /* origem inválida */ }
    if (host !== req.headers.host) return res.status(403).json({ erro: 'Origem não permitida.' });
  }
  next();
}

export function auditar(db, { usuario = 'sistema', acao, detalhes = {}, ip = '' }) {
  const em = Date.now();
  const anterior = db.um('SELECT hash FROM auditoria ORDER BY id DESC LIMIT 1')?.hash ?? '';
  const d = JSON.stringify(detalhes);
  db.exec('INSERT INTO auditoria (em,usuario,acao,detalhes,ip,hash) VALUES (?,?,?,?,?,?)',
    em, usuario, acao, d, ip, sha256([anterior, em, usuario, acao, d, ip].join('|')));
}

export function auditoriaIntegra(db) {
  let anterior = '';
  for (const l of db.todos('SELECT * FROM auditoria ORDER BY id')) {
    if (l.hash !== sha256([anterior, l.em, l.usuario, l.acao, l.detalhes, l.ip].join('|'))) return false;
    anterior = l.hash;
  }
  return true;
}
