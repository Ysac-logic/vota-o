import express from 'express';
import path from 'node:path';
import { RAIZ, carregarConfig } from './config.js';
import { abrirBanco } from './db.js';
import { cabecalhos, criarLimitador, hashSenha, validarSenha, auditar, Erro } from './seguranca.js';
import { criarCanal } from './tempo-real.js';
import { criarApresentacao } from './dominio/apresentacao.js';
import { varrerInterrompidas } from './dominio/sessoes.js';
import { criarRotas } from './rotas.js';

export function criarAdmin(db, login, senha) {
  validarSenha(senha);
  db.exec(`INSERT INTO usuarios (nome,login,senha_hash,papel,criado_em) VALUES (?,?,?,'admin',?)
    ON CONFLICT(login) DO UPDATE SET senha_hash=excluded.senha_hash, papel='admin', ativo=1`,
    'Administrador', login, hashSenha(senha), Date.now());
  auditar(db, { acao: 'usuario.admin_definido', detalhes: { login } });
}

export function criarApp(extra) {
  const config = carregarConfig(extra);
  const db = abrirBanco(path.join(config.dirDados, 'urna.db'));
  const ctx = { db, config, chave: config.chave, canal: criarCanal(), limitar: criarLimitador() };
  if (config.adminSenha && !db.um('SELECT 1 FROM usuarios')) criarAdmin(db, config.adminUsuario, config.adminSenha);
  ctx.apresentacao = criarApresentacao(ctx);

  const app = express();
  app.disable('x-powered-by');
  if (config.confiarProxy) app.set('trust proxy', 1);
  app.use(cabecalhos);
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    express.json({ limit: '1200kb' }), (req, res, next) => { req.body ??= {}; next(); }, criarRotas(ctx));

  app.get('/img/:id', (req, res) => {
    const i = db.um('SELECT mime, dados FROM imagens WHERE id=?', req.params.id);
    if (!i) return res.sendStatus(404);
    res.type(i.mime).set('Cache-Control', 'public, max-age=31536000, immutable').send(Buffer.from(i.dados));
  });
  app.use('/fontes', express.static(path.join(RAIZ, 'node_modules', '@fontsource', 'atkinson-hyperlegible')));
  const publico = path.join(RAIZ, 'public');
  app.use(express.static(publico, { index: 'index.html' }));
  for (const [rota, arquivo] of [['/admin', 'admin.html'], ['/urna', 'urna.html'], ['/apresentacao', 'telao.html'], ['/validar', 'validar.html']]) {
    app.get(rota, (req, res) => res.sendFile(path.join(publico, arquivo)));
  }

  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    if (e instanceof Erro) return res.status(e.status).json({ erro: e.message });
    if (e.type === 'entity.too.large') return res.status(413).json({ erro: 'Arquivo muito grande.' });
    if (e.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Requisição inválida.' });
    if (e.code === 'ERR_SQLITE_ERROR') {
      if (/UNIQUE constraint/.test(e.message)) return res.status(409).json({ erro: 'Registro duplicado.' });
      if (e.errcode === 1811) return res.status(409).json({ erro: e.message });
    }
    console.error(e);
    res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
  });

  const varredura = setInterval(() => varrerInterrompidas(ctx), 5000);
  varredura.unref();

  return {
    app, ctx,
    fechar() {
      clearInterval(varredura);
      ctx.apresentacao.parar();
      ctx.canal.encerrar();
      db.fechar();
    }
  };
}
