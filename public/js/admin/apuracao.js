import { html, icone, selo, STATUS, fotoDe } from '../comum.js';
import { estado, pode, votacaoAtual, fechada, selecionar, chamar, aviso, vazio, botao, fmt } from './nucleo.js';

const SITUACAO = { eleito: ['Eleito', 'verde'], empate: ['Empate — aguardando desempate', 'ambar'], nao_eleito: ['Não eleito', 'cinza'] };
const bloqueado = () => vazio('Resultados protegidos', 'Os resultados individuais e relatórios são liberados somente após o encerramento oficial da votação.',
  html`<a class="btn" href="#/dashboard">Ir ao Dashboard</a>`);
const comando = (acao, rotulo, nome, classe = '') => botao('comando', rotulo, { id: acao, nome, classe: `btn-pequeno ${classe}` });
const FASES = { espera: 'Tela de espera', abertura: 'Abertura', categoria: 'Categoria', geral: 'Resultado geral' };

export const resultados = {
  titulo: 'Resultados', icone: 'grafico', permissao: 'resultados.ver', precisaVotacao: true,
  async render() {
    const v = votacaoAtual();
    if (!fechada(v)) return bloqueado();
    const r = await chamar(`/admin/votacoes/${v.id}/resultado`);
    const a = r.apresentacao;
    const aqui = a.votacao_id === v.id;
    const s = r.dados.estatisticas;
    return html`
      <section class="cartao destaque-votacao">
        <div><h2>${v.nome}</h2><p>${s.participantes} participantes · ${s.votos} votos · ${fmt.duracao(s.duracaoMs)}</p>
          ${selo(r.integro ? ['Integridade verificada', 'verde'] : ['FALHA DE INTEGRIDADE', 'vermelho'])}</div>
        <div class="grupo">
          ${pode('apresentacao.controlar') && botao('apresentar', 'APRESENTAR RESULTADOS', { nome: 'tocar', classe: 'btn-primario btn-grande' })}
          <a class="btn" href="/apresentacao" target="_blank" rel="noopener">${icone('monitor')} Abrir telão</a>
          ${r.dados.categorias.some((c) => c.empate) && pode('votacoes.gerir') && botao('desempate', 'Criar votação de desempate', {})}
        </div>
      </section>
      ${aqui && pode('apresentacao.controlar') && html`<section class="cartao controle"><h3>Controle remoto do telão</h3>
        <p class="suave" role="status">${FASES[a.fase]}${a.fase === 'categoria' ? `: ${r.dados.categorias[a.indice].nome}` : ''} · ${a.tocando ? 'reproduzindo' : 'pausado'} · modo ${a.modo === 'auto' ? 'automático' : 'manual'}</p>
        <div class="grupo">
          ${comando('anterior', 'Categoria anterior', 'esquerda')}
          ${comando(a.tocando ? 'pausar' : 'tocar', a.tocando ? 'Pausar' : 'Reproduzir', a.tocando ? 'pausar' : 'tocar', 'btn-primario')}
          ${comando('proxima', 'Próxima categoria', 'direita')}
          ${comando('repetir', 'Repetir animação', 'repetir')}
          ${comando(a.modo === 'auto' ? 'manual' : 'auto', a.modo === 'auto' ? 'Mudar para manual' : 'Mudar para automático', 'relogio')}
          ${comando('audio', a.audio ? 'Desativar áudio' : 'Ativar áudio', a.audio ? 'som' : 'mudo')}
          ${comando('geral', 'Resultado geral', 'lista')}
          ${comando('espera', 'Encerrar apresentação', 'fechar')}
        </div></section>`}
      <div class="resultados">${r.dados.categorias.map((c) => html`<section class="cartao">
        <h3>${c.nome}</h3><p class="suave">${c.vagas} vaga(s) · ${c.total} votos válidos</p>
        <ol class="placar">${c.candidatos.map((x) => html`<li class="${x.situacao}">
          <span class="numero">${x.posicao}º</span><img src="${fotoDe(x.foto_id)}" alt="">
          <div><div class="topo"><strong>${x.nome}</strong><span>${x.votos} · ${fmt.pct(x.percentual)}</span></div>
          <div class="barra"><span style="width:${x.percentual}%"></span></div>
          ${selo(SITUACAO[x.situacao])}${x.desempate && html` <small>Desempate por ${x.desempate}</small>`}</div></li>`)}</ol>
      </section>`)}</div>`;
  },
  acoes: {
    apresentar: async () => {
      await chamar('/telao/comando', { comando: 'apresentar', votacao: estado.votacaoId });
      aviso('Apresentação iniciada no telão.');
    },
    comando: ({ id }) => chamar('/telao/comando', { comando: id }),
    desempate: async () => {
      selecionar((await chamar(`/admin/votacoes/${estado.votacaoId}/desempate`, {})).id);
      aviso('Votação de desempate criada como rascunho.');
      location.hash = '#/votacoes';
    }
  }
};

function imprimir(url) {
  document.querySelector('#impressao')?.remove();
  const quadro = document.createElement('iframe');
  quadro.id = 'impressao';
  quadro.className = 'quadro-impressao';
  quadro.src = url;
  quadro.onload = () => setTimeout(() => {
    try { quadro.contentWindow.print(); } catch { window.open(url, '_blank', 'noopener'); }
  }, 600);
  document.body.append(quadro);
}

export const relatorios = {
  titulo: 'Relatórios', icone: 'arquivo', permissao: 'relatorios.emitir', precisaVotacao: true,
  async render() {
    const v = votacaoAtual();
    if (!fechada(v)) return bloqueado();
    const lista = await chamar(`/admin/votacoes/${v.id}/relatorios`);
    return html`<div class="barra-acoes">${botao('emitir', 'Emitir relatório oficial (PDF)', { nome: 'arquivo', classe: 'btn-primario' })}
        <a class="btn" href="/api/admin/votacoes/${v.id}/csv">${icone('baixar')} Exportar CSV</a></div>
      ${lista.length ? html`<div class="lista">${lista.map((r) => html`<article class="cartao item">
        <div><h3>${r.id}</h3><p class="suave">Emitido em ${fmt.dataHora(r.emitido_em)} por ${r.emitido_por}</p><p>Verificação: <code>${r.verificacao}</code></p></div>
        <div class="grupo">
          <a class="btn btn-pequeno" href="/api/admin/relatorios/${r.id}/pdf" target="_blank" rel="noopener">${icone('olho')} Visualizar</a>
          <a class="btn btn-pequeno" href="/api/admin/relatorios/${r.id}/pdf?baixar=1">${icone('baixar')} Baixar</a>
          ${botao('imprimir', 'Imprimir', { id: r.id, nome: 'imprimir', classe: 'btn-pequeno' })}
          <a class="btn btn-pequeno" href="/validar?codigo=${r.verificacao}" target="_blank" rel="noopener">Validar</a>
        </div></article>`)}</div>` : vazio('Nenhum relatório emitido', 'Emita o relatório oficial com os dados consolidados.')}`;
  },
  acoes: {
    emitir: async () => {
      await chamar(`/admin/votacoes/${estado.votacaoId}/relatorios`, {});
      aviso('Relatório emitido.');
    },
    imprimir: ({ id }) => imprimir(`/api/admin/relatorios/${id}/pdf`)
  }
};

const abrir = (destino) => ({ id }) => { selecionar(id); location.hash = destino; };

export const historico = {
  titulo: 'Histórico de votações', icone: 'relogio', permissao: 'resultados.ver',
  async render() {
    const lista = estado.votacoes.filter(fechada);
    if (!lista.length) return vazio('Histórico vazio', 'As votações encerradas aparecerão aqui, cada uma com seus próprios resultados.');
    return html`<div class="lista">${lista.map((v) => html`<article class="cartao item">
      <div><h3>${v.nome}</h3><p class="suave">${v.igreja} · ${fmt.data(v.data)} · ${v.concluidas} participantes · encerrada em ${fmt.dataHora(v.encerrada_em)}</p>${selo(STATUS[v.status])}</div>
      <div class="grupo">
        ${botao('ver', 'Resultados', { id: v.id, classe: 'btn-primario btn-pequeno' })}
        ${pode('relatorios.emitir') && botao('relatorios', 'Relatórios', { id: v.id, classe: 'btn-pequeno' })}
        ${pode('votacoes.gerir') && html`${botao('duplicar', 'Duplicar estrutura', { id: v.id, classe: 'btn-pequeno' })}
          ${botao(v.status === 'arquivada' ? 'desarquivar' : 'arquivar', v.status === 'arquivada' ? 'Desarquivar' : 'Arquivar', { id: v.id, classe: 'btn-pequeno' })}`}
      </div></article>`)}</div>`;
  },
  acoes: {
    ver: abrir('#/resultados'),
    relatorios: abrir('#/relatorios'),
    duplicar: async ({ id }) => {
      selecionar((await chamar(`/admin/votacoes/${id}/duplicar`, {})).id);
      location.hash = '#/votacoes';
    },
    arquivar: ({ id }) => chamar(`/admin/votacoes/${id}/acao`, { acao: 'arquivar' }),
    desarquivar: ({ id }) => chamar(`/admin/votacoes/${id}/acao`, { acao: 'desarquivar' })
  }
};
