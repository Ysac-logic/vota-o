import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(RAIZ, '.env')); } catch { /* .env opcional */ }

export function carregarConfig(extra = {}) {
  const env = process.env;
  const dirDados = path.resolve(RAIZ, extra.dirDados ?? env.DADOS_DIR ?? 'dados');
  mkdirSync(dirDados, { recursive: true });

  let segredo = env.CHAVE_SECRETA;
  if (!segredo) {
    const arquivo = path.join(dirDados, 'chave.key');
    if (!existsSync(arquivo)) writeFileSync(arquivo, randomBytes(32).toString('hex'), { mode: 0o600 });
    segredo = readFileSync(arquivo, 'utf8').trim();
  }

  return {
    dirDados,
    chave: createHash('sha256').update(segredo).digest(),
    porta: Number(env.PORTA ?? env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    urlPublica: (env.URL_PUBLICA ?? '').replace(/\/$/, ''),
    cookieSeguro: env.COOKIE_SEGURO === 'true',
    confiarProxy: env.CONFIAR_PROXY === 'true',
    tlsCert: env.TLS_CERT || null,
    tlsKey: env.TLS_KEY || null,
    adminUsuario: env.ADMIN_USUARIO || 'admin',
    adminSenha: env.ADMIN_SENHA || null,
    demo: env.MODO === 'demo',
    fuso: env.FUSO ?? 'America/Sao_Paulo',
    semSinalMs: Number(env.SESSAO_SEM_SINAL_SEG ?? 45) * 1000,
    intervaloMinimoMs: 1800,
    limiteGeral: 1500,
    ...extra,
    dirDados
  };
}
