import { criarAdmin, criarApp } from '../server/app.js';

const [login, senha] = process.argv.slice(2);
if (!login || !senha) {
  console.error('Uso: npm run criar-admin -- <usuario> "<senha com 8+ caracteres>"');
  process.exit(1);
}
const { ctx, fechar } = criarApp();
try {
  criarAdmin(ctx.db, login, senha);
  console.log(`Administrador "${login}" definido.`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  fechar();
}
