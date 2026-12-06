import { exigir } from '../seguranca.js';
import { votacao, votacaoAtiva } from './cadastro.js';
import { resultado } from './apuracao.js';

const TEMPO = { abertura: 3200, primeiro: 900, passo: 1800, permanencia: 11000 };

export function criarApresentacao(ctx) {
  const salvo = ctx.db.um("SELECT valor FROM configuracoes WHERE chave='apresentacao'")?.valor;
  let estado = salvo ? JSON.parse(salvo)
    : { votacao_id: null, fase: 'espera', indice: 0, passo: 0, tocando: true, modo: 'manual', audio: true, rodada: 0 };
  let relogio = null;

  const dados = () => (estado.votacao_id ? resultado(ctx, estado.votacao_id).dados : null);

  function publicar() {
    ctx.db.exec("INSERT INTO configuracoes VALUES ('apresentacao',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", JSON.stringify(estado));
    ctx.canal.emitir('apresentacao', ['telao', 'admin']);
    agendar();
  }

  function irPara(indice) {
    Object.assign(estado, { fase: 'categoria', indice, passo: 0, tocando: true, rodada: estado.rodada + 1 });
  }

  function avancar() {
    if (estado.fase === 'abertura') irPara(0);
    else if (estado.fase === 'categoria') {
      if (estado.indice + 1 < dados().categorias.length) irPara(estado.indice + 1);
      else Object.assign(estado, { fase: 'geral', rodada: estado.rodada + 1 });
    }
  }

  function agendar() {
    clearTimeout(relogio);
    if (!estado.tocando || !estado.votacao_id) return;
    let espera = null;
    let acao = avancar;
    if (estado.fase === 'abertura') espera = TEMPO.abertura;
    else if (estado.fase === 'categoria') {
      const total = dados().categorias[estado.indice].candidatos.length;
      if (estado.passo < total) {
        espera = estado.passo === 0 ? TEMPO.primeiro : TEMPO.passo;
        acao = () => estado.passo++;
      } else if (estado.modo === 'auto') espera = TEMPO.permanencia;
    }
    if (espera === null) return;
    relogio = setTimeout(() => { acao(); publicar(); }, espera);
    relogio.unref();
  }

  const COMANDOS = {
    apresentar(id) {
      resultado(ctx, id);
      Object.assign(estado, { votacao_id: id, fase: 'abertura', indice: 0, passo: 0, tocando: true, rodada: estado.rodada + 1 });
    },
    proxima: avancar,
    anterior() {
      if (estado.fase === 'geral') irPara(dados().categorias.length - 1);
      else if (estado.fase === 'categoria') irPara(Math.max(0, estado.indice - 1));
    },
    tocar: () => (estado.tocando = true),
    pausar: () => (estado.tocando = false),
    alternar: () => (estado.tocando = !estado.tocando),
    repetir() {
      if (estado.fase === 'categoria') irPara(estado.indice);
      else Object.assign(estado, { tocando: true, rodada: estado.rodada + 1 });
    },
    auto: () => Object.assign(estado, { modo: 'auto', tocando: true }),
    manual: () => (estado.modo = 'manual'),
    audio: () => (estado.audio = !estado.audio),
    geral: () => Object.assign(estado, { fase: 'geral', rodada: estado.rodada + 1 }),
    espera: () => Object.assign(estado, { fase: 'espera', votacao_id: null })
  };

  agendar();

  return {
    comando(nome, id) {
      exigir(Object.hasOwn(COMANDOS, nome), 'Comando inválido.');
      exigir(nome === 'apresentar' || nome === 'audio' || nome === 'espera' || estado.votacao_id, 'Nenhuma apresentação iniciada.', 409);
      COMANDOS[nome](id);
      publicar();
    },
    estado() {
      if (estado.votacao_id) return { estado, resultado: resultado(ctx, estado.votacao_id).dados, votacao: null };
      const v = votacaoAtiva(ctx.db)
        ?? ctx.db.um("SELECT * FROM votacoes WHERE status IN ('aguardando','encerrada') ORDER BY COALESCE(encerrada_em,criada_em) DESC LIMIT 1");
      const logoGeral = ctx.db.um("SELECT valor FROM configuracoes WHERE chave='logo_id'")?.valor ?? null;
      return {
        estado,
        resultado: null,
        votacao: v ? { nome: v.nome, igreja: v.igreja, status: votacao(ctx.db, v.id).status, logo_id: v.logo_id ?? logoGeral } : { logo_id: logoGeral }
      };
    },
    parar: () => clearTimeout(relogio)
  };
}
