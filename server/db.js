import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

export function abrirBanco(arquivo) {
  const sql = new DatabaseSync(arquivo);
  sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;');
  migrar(sql);

  const cache = new Map();
  const preparar = (s) => {
    if (!cache.has(s)) cache.set(s, sql.prepare(s));
    return cache.get(s);
  };

  return {
    um: (s, ...p) => preparar(s).get(...p),
    todos: (s, ...p) => preparar(s).all(...p),
    exec: (s, ...p) => preparar(s).run(...p),
    tx(fn) {
      sql.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        sql.exec('COMMIT');
        return r;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
    backup(destino) {
      mkdirSync(path.dirname(destino), { recursive: true });
      sql.prepare('VACUUM INTO ?').run(destino);
      return destino;
    },
    fechar: () => sql.close()
  };
}

function migrar(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS _migracoes (nome TEXT PRIMARY KEY)');
  const dir = path.join(RAIZ, 'server', 'migrations');
  for (const nome of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (sql.prepare('SELECT 1 FROM _migracoes WHERE nome=?').get(nome)) continue;
    sql.exec('BEGIN');
    sql.exec(readFileSync(path.join(dir, nome), 'utf8'));
    sql.prepare('INSERT INTO _migracoes VALUES (?)').run(nome);
    sql.exec('COMMIT');
  }
}

export const nomeBackup = (motivo) =>
  `urna-${new Date().toISOString().replace(/[:.]/g, '-')}-${motivo}.db`;
