import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { criarApp } from './app.js';

export function iniciar(extra) {
  const { app, ctx, fechar } = criarApp(extra);
  const c = ctx.config;
  const seguro = Boolean(c.tlsCert && c.tlsKey);
  const servidor = seguro
    ? createSecureServer({ cert: readFileSync(c.tlsCert), key: readFileSync(c.tlsKey) }, app)
    : createServer(app);

  servidor.listen(c.porta, c.host, () => {
    const protocolo = seguro ? 'https' : 'http';
    const ips = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
    console.log(`\nUrna IML ${c.demo ? '(DEMONSTRAÇÃO)' : ''}`);
    for (const h of ['localhost', ...ips]) console.log(`  ${protocolo}://${h}:${c.porta}`);
    if (!ctx.db.um('SELECT 1 FROM usuarios')) console.log('\nNenhum usuário. Execute: npm run criar-admin -- admin "SuaSenhaForte"');
  });

  for (const sinal of ['SIGINT', 'SIGTERM']) {
    process.on(sinal, () => {
      fechar();
      servidor.close();
      process.exit(0);
    });
  }
  return { servidor, ctx };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('server/index.js')) iniciar();
