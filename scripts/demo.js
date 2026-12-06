// Ambiente de demonstração: dados fictícios em dados-demo/, separado da produção.
import { iniciar } from '../server/index.js';
import { hashSenha } from '../server/seguranca.js';
import * as cad from '../server/dominio/cadastro.js';
import * as ses from '../server/dominio/sessoes.js';

export const SENHA_DEMO = 'demo12345';

export function semear(ctx) {
  const { db } = ctx;
  if (db.um('SELECT 1 FROM usuarios')) return false;
  for (const [nome, login, papel] of [['Administrador Demo', 'admin', 'admin'], ['Mesário Demo', 'mesario', 'mesario'], ['Telão Demo', 'telao', 'apresentacao']]) {
    db.exec('INSERT INTO usuarios (nome,login,senha_hash,papel,criado_em) VALUES (?,?,?,?,?)', nome, login, hashSenha(SENHA_DEMO), papel, Date.now());
  }
  const id = cad.criarVotacao(db, {
    nome: 'Eleição de Oficiais (Demonstração)', igreja: 'Igreja local fictícia', data: new Date().toLocaleDateString('sv'),
    local: 'Salão de reuniões', responsavel: 'Pessoa fictícia', descricao: 'Dados fictícios para testes.'
  });
  const nomes = ['Ana Exemplo', 'Bruno Modelo', 'Carla Teste', 'Daniel Fictício', 'Elisa Amostra', 'Fábio Ensaio', 'Gabriela Piloto',
    'Heitor Simulado', 'Isabela Protótipo', 'João Demonstração', 'Karina Esboço', 'Lucas Rascunho'];
  cad.categoriasDe(db, id).forEach((c, i) => {
    const quantos = i === 0 ? 10 : 4 + (i % 3);
    for (let n = 0; n < quantos; n++) cad.criarCandidato(db, c.id, { nome: nomes[(i + n) % nomes.length] });
  });
  cad.adicionarParticipantes(db, id, Array.from({ length: 20 }, (_, i) => `Participante Fictício ${String(i + 1).padStart(2, '0')}`).join('\n'));
  cad.mudarStatus(db, id, 'preparar');
  return true;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/demo.js')) {
  const { ctx } = iniciar({ dirDados: 'dados-demo', demo: true, adminSenha: null });
  const novo = semear(ctx);
  const nome = 'Urna Demo';
  const existente = ctx.db.um('SELECT id, token_hash FROM urnas WHERE nome=?', nome);
  const codigo = !existente ? ses.criarUrna(ctx, nome).codigo : !existente.token_hash ? ses.gerarPareamento(ctx, existente.id).codigo : null;
  console.log(`\nDEMONSTRAÇÃO ${novo ? 'criada' : 'carregada'} — usuários: admin, mesario, telao — senha: ${SENHA_DEMO}`);
  if (codigo) console.log(`Código para parear a urna (válido por 15 min): ${codigo}`);
}
