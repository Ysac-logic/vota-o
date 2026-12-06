import { html, icone, selo, STATUS, fotoDe } from '../comum.js';
import { estado, pode, editavel, selecionar, chamar, aviso, confirmar, informar, formulario, vazio, botao, fmt } from './nucleo.js';
import { recortar } from './recorte.js';

const recarregar = () => estado.atualizar();
const resumo = (itens) => html`<dl class="resumo">${itens.map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl>`;

async function iniciarVotacao(id) {
  const v = await chamar(`/admin/votacoes/${id}`);
  if (v.pendencias.length) return informar('Ainda não é possível iniciar', html`<ul>${v.pendencias.map((p) => html`<li>${p}</li>`)}</ul>`);
  const candidatos = v.categorias.reduce((n, c) => n + c.candidatos.filter((x) => x.ativo).length, 0);
  const sim = await confirmar({
    titulo: 'Iniciar votação',
    corpo: html`${resumo([['Votação', v.nome], ['Categorias', v.categorias.length], ['Candidatos', candidatos], ['Data e horário', fmt.dataHora(Date.now())]])}
      <p class="nota nota-ambar">Após o início, as configurações eleitorais, categorias e candidatos ficam <strong>bloqueados</strong>.</p>`,
    botao: 'INICIAR VOTAÇÃO', classe: 'btn-sucesso'
  });
  if (!sim) return;
  await chamar(`/admin/votacoes/${id}/acao`, { acao: 'iniciar' });
  aviso('Votação iniciada. A urna está liberada.');
}

async function encerrarVotacao(id) {
  const { votacao: v, estatisticas: s } = await chamar(`/admin/votacoes/${id}/painel`);
  const abertas = s.andamento + s.autorizadas + s.interrompidas;
  const dados = resumo([['Sessões iniciadas', s.iniciadas], ['Concluídas', s.concluidas], ['Em andamento ou abertas', abertas],
    ['Canceladas', s.canceladas], ['Votos contabilizados', s.votos], ['Duração', fmt.duracao(s.duracaoMs)]]);
  if (abertas) {
    return informar('Há sessões abertas', html`${dados}<p class="nota nota-ambar">Conclua ou cancele formalmente todas as sessões (incluindo interrompidas) antes de encerrar.</p>`);
  }
  formulario({
    titulo: `Encerrar votação: ${v.nome}`,
    antes: html`${dados}<p class="nota nota-vermelha">O encerramento é <strong>definitivo</strong>: novas sessões e votos serão bloqueados.</p>`,
    campos: [{ nome: 'confirmacao', rotulo: 'Digite ENCERRAR para confirmar', obrigatorio: true, total: true },
      { nome: 'senha', rotulo: 'Sua senha de administrador', tipo: 'password', obrigatorio: true, total: true }],
    botao: 'ENCERRAR VOTAÇÃO', classe: 'btn-perigo',
    aoEnviar: async (d) => {
      await chamar(`/admin/votacoes/${id}/encerrar`, d);
      aviso('Votação encerrada e apuração consolidada.');
      recarregar();
    }
  });
}

function acoesDeStatus(v) {
  if (!pode('votacoes.gerir')) return '';
  const id = v.id;
  const iniciar = botao('iniciar', 'INICIAR VOTAÇÃO', { id, nome: 'tocar', classe: 'btn-sucesso btn-grande' });
  const encerrar = botao('encerrar', 'ENCERRAR VOTAÇÃO', { id, classe: 'btn-perigo btn-grande' });
  return {
    rascunho: html`${botao('preparar', 'Marcar como pronta', { id })}${iniciar}`,
    aguardando: html`${botao('reabrir', 'Voltar a rascunho', { id })}${iniciar}`,
    andamento: html`${botao('pausar', 'Pausar', { id, nome: 'pausar' })}${encerrar}`,
    pausada: html`${botao('retomar', 'Retomar', { id, nome: 'tocar', classe: 'btn-primario' })}${encerrar}`,
    encerrada: html`<a class="btn btn-primario btn-grande" href="#/resultados">${icone('grafico')} Ver resultados</a>`
  }[v.status] ?? '';
}

async function mudar(id, acao, mensagem) {
  await chamar(`/admin/votacoes/${id}/acao`, { acao });
  aviso(mensagem);
}

const acoesCiclo = {
  iniciar: ({ id }) => iniciarVotacao(id),
  encerrar: ({ id }) => encerrarVotacao(id),
  preparar: ({ id }) => mudar(id, 'preparar', 'Votação aguardando início.'),
  reabrir: ({ id }) => mudar(id, 'reabrir', 'Votação voltou a rascunho.'),
  pausar: ({ id }) => mudar(id, 'pausar', 'Votação pausada.'),
  retomar: ({ id }) => mudar(id, 'retomar', 'Votação retomada.')
};

async function formularioVotacao(atual) {
  const config = await chamar('/admin/configuracoes');
  const v = atual ?? { igreja: config.igreja ?? '', data: new Date().toLocaleDateString('sv'), permite_multiplos: 1, desempate: [] };
  const padrao = ['Secretário', 'Tesoureiro', 'Diretor de Patrimônio', 'Vice-Secretário', 'Vice-Tesoureiro', 'Ecônomo', 'Diretor de Missões', 'Superintendente da Escola Bíblica Dominical (EBD)'];
  formulario({
    titulo: atual ? 'Editar votação' : 'Nova votação', largo: true,
    campos: [
      { nome: 'nome', rotulo: 'Nome da votação', valor: v.nome, obrigatorio: true, total: true },
      { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', valor: v.descricao },
      { nome: 'igreja', rotulo: 'Igreja local', valor: v.igreja, obrigatorio: true },
      { nome: 'local', rotulo: 'Local', valor: v.local },
      { nome: 'data', rotulo: 'Data', tipo: 'date', valor: v.data, obrigatorio: true },
      { nome: 'responsavel', rotulo: 'Responsável pela votação', valor: v.responsavel },
      { nome: 'previstos', rotulo: 'Participantes previstos (opcional)', tipo: 'number', min: 0, valor: v.previstos },
      { nome: 'desempate', rotulo: 'Critério de desempate (definido antes do início)', tipo: 'select', valor: v.desempate.join(','), opcoes: [
        ['', 'Nenhum: declarar empate e realizar nova votação'], ['membresia', 'Maior tempo de membresia'], ['idade', 'Maior idade'],
        ['membresia,idade', 'Membresia e depois idade'], ['idade,membresia', 'Idade e depois membresia']] },
      { nome: 'logo_id', rotulo: 'Logo desta votação (opcional)', tipo: 'imagem', logo: true, valor: v.logo_id },
      { nome: 'permite_multiplos', rotulo: 'Permitir a mesma pessoa em mais de um cargo', tipo: 'checkbox', valor: v.permite_multiplos },
      ...(atual ? [] : [{ nome: 'categorias', rotulo: 'Categorias participantes', tipo: 'checks', opcoes: padrao }])
    ],
    aoEnviar: async (d) => {
      const corpo = { ...d, desempate: d.desempate ? d.desempate.split(',') : [] };
      if (atual) await chamar(`/admin/votacoes/${atual.id}`, corpo, 'PUT');
      else selecionar((await chamar('/admin/votacoes', corpo)).id);
      aviso('Votação salva.');
      recarregar();
    }
  });
}

const indicador = (rotulo, valor, tom = '') => html`<div class="indicador ${tom}"><span>${rotulo}</span><strong>${valor}</strong></div>`;

const dashboard = {
  titulo: 'Dashboard', icone: 'painel', permissao: 'painel.ver', precisaVotacao: true,
  async render() {
    const p = await chamar(`/admin/votacoes/${estado.votacaoId}/painel`);
    const v = p.votacao;
    const s = p.estatisticas;
    estado.deslocamento = p.agora - Date.now();
    const maximo = Math.max(1, s.concluidas);
    return html`
      <section class="cartao destaque-votacao">
        <div><p class="rotulo">Votação atual</p><h2>${v.nome}</h2><p>${v.igreja} · ${fmt.data(v.data)}</p>${selo(STATUS[v.status])}</div>
        <div class="grupo">${acoesDeStatus(v)}</div>
      </section>
      <div class="indicadores">
        ${indicador('Sessões iniciadas', s.iniciadas)}
        ${indicador('Sessões concluídas', s.concluidas, 'verde')}
        ${indicador('Em andamento', s.andamento, 'azul')}
        ${indicador('Interrompidas', s.interrompidas, s.interrompidas ? 'ambar' : '')}
        ${indicador('Canceladas', s.canceladas)}
        ${indicador('Votos válidos contabilizados', s.votos)}
        ${indicador('Participantes que concluíram', s.previstos ? `${s.participantes} de ${s.previstos}` : s.participantes)}
        ${indicador('Sessões concluídas (%)', fmt.pct(s.percentualConcluidas))}
        ${indicador('Categorias', s.categorias)}
        ${indicador('Candidatos', s.candidatos)}
        ${indicador('Horário de início', v.iniciada_em ? fmt.hora(v.iniciada_em) : '—')}
        <div class="indicador"><span>Tempo decorrido</span>${v.iniciada_em
          ? html`<strong data-desde="${v.iniciada_em}" data-ate="${v.encerrada_em}">${fmt.duracao(s.duracaoMs)}</strong>` : html`<strong>—</strong>`}</div>
        ${indicador('Duração média por sessão', fmt.duracao(s.mediaMs))}
        ${indicador('Presentes / habilitados', `${s.presentes} / ${s.habilitados}`)}
      </div>
      <div class="duas">
        <section class="cartao"><h3>Votos registrados por categoria</h3>
          <p class="suave">Contagem por candidato disponível somente após o encerramento.</p>
          <ul class="barras">${p.porCategoria.map((c) => html`<li><div><span>${c.nome}</span><strong>${c.votos}</strong></div><div class="barra"><span style="width:${(c.votos / maximo) * 100}%"></span></div></li>`)}</ul>
        </section>
        <section class="cartao"><h3>Urnas</h3>
          ${p.urnas.length ? html`<ul class="urnas">${p.urnas.map((u) => html`<li><span class="ponto ${u.online ? 'on' : ''}"></span><strong>${u.nome}</strong><span>${u.online ? 'Conectado' : 'Sem sinal'}${u.sessao && ` · ${u.sessao.codigo}`}</span></li>`)}</ul>`
            : html`<p class="suave">Nenhuma urna cadastrada.</p>`}
          <p class="grupo"><a class="btn btn-pequeno" href="/urna" target="_blank" rel="noopener">${icone('monitor')} Abrir urna</a></p>
        </section>
      </div>`;
  },
  acoes: acoesCiclo
};

const votacoes = {
  titulo: 'Votações', icone: 'voto', permissao: 'votacoes.gerir',
  async render() {
    const ativas = estado.votacoes.filter((v) => v.status !== 'arquivada');
    return html`<div class="barra-acoes">${botao('nova', 'Nova votação', { nome: 'mais', classe: 'btn-primario' })}</div>
      ${ativas.length ? html`<div class="lista">${ativas.map((v) => html`
        <article class="cartao item ${v.id === estado.votacaoId ? 'atual' : ''}">
          <div><h3>${v.nome}</h3><p class="suave">${v.igreja} · ${fmt.data(v.data)} · ${v.categorias} categorias · ${v.candidatos} candidatos · ${v.concluidas} participações</p>${selo(STATUS[v.status])}</div>
          <div class="grupo">
            ${botao('abrir', 'Abrir', { id: v.id, classe: 'btn-primario btn-pequeno' })}
            ${editavel(v) && botao('editar', 'Editar', { id: v.id, nome: 'editar', classe: 'btn-pequeno' })}
            ${botao('duplicar', 'Duplicar', { id: v.id, classe: 'btn-pequeno' })}
            ${v.status === 'rascunho' && botao('excluir', '', { id: v.id, nome: 'lixeira', titulo: 'Excluir rascunho', classe: 'btn-pequeno' })}
          </div>
        </article>`)}</div>` : vazio('Nenhuma votação criada', 'Crie a primeira votação para cadastrar categorias e candidatos.')}`;
  },
  acoes: {
    nova: () => formularioVotacao(),
    abrir: ({ id }) => { selecionar(id); location.hash = '#/dashboard'; },
    editar: async ({ id }) => formularioVotacao(await chamar(`/admin/votacoes/${id}`)),
    duplicar: async ({ id }) => {
      selecionar((await chamar(`/admin/votacoes/${id}/duplicar`, {})).id);
      aviso('Estrutura duplicada, sem votos nem sessões.');
    },
    excluir: async ({ id }) => {
      if (!(await confirmar({ titulo: 'Excluir rascunho', corpo: html`<p>Categorias, candidatos e participantes deste rascunho serão removidos.</p>`, botao: 'Excluir', classe: 'btn-perigo' }))) return;
      await chamar(`/admin/votacoes/${id}`, undefined, 'DELETE');
      aviso('Rascunho excluído.');
    }
  }
};

// Só votações em rascunho (ou aguardando início) aceitam alterações.
const bloqueio = (v) => {
  if (editavel(v)) return '';
  const motivo = ['encerrada', 'arquivada'].includes(v.status) ? 'já foi encerrada' : 'já foi iniciada';
  const livre = estado.votacoes.find((x) => editavel(x));
  return html`<p class="nota nota-azul">${icone('escudo')} A votação "${v.nome}" ${motivo}: a configuração está bloqueada.
    ${livre ? html`<button class="btn btn-pequeno" data-acao="abrir-livre" data-id="${livre.id}">Abrir "${livre.nome}"</button>`
      : 'Crie uma nova votação em Votações para cadastrar candidatos.'}</p>`;
};
const abrirLivre = ({ id }) => selecionar(id);
const detalhe = () => chamar(`/admin/votacoes/${estado.votacaoId}`);

function formularioCategoria(c) {
  formulario({
    titulo: c ? 'Editar categoria' : 'Nova categoria',
    campos: [{ nome: 'nome', rotulo: 'Nome do cargo', valor: c?.nome, obrigatorio: true, total: true },
      { nome: 'vagas', rotulo: 'Quantidade de vagas', tipo: 'number', min: 1, max: 20, valor: c?.vagas ?? 1, obrigatorio: true },
      { nome: 'max_escolhas', rotulo: 'Votos por eleitor (até quantos candidatos)', tipo: 'number', min: 1, max: 20, valor: c?.max_escolhas ?? 1, obrigatorio: true }],
    aoEnviar: async (d) => {
      await chamar(c ? `/admin/categorias/${c.id}` : `/admin/votacoes/${estado.votacaoId}/categorias`, d, c ? 'PUT' : 'POST');
      aviso('Categoria salva.');
      recarregar();
    }
  });
}

function trocar(lista, id, sentido) {
  const ids = lista.map((x) => x.id);
  const i = ids.indexOf(Number(id));
  const j = i + sentido;
  if (j < 0 || j >= ids.length) return null;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}

async function moverCategoria(id, sentido) {
  const ids = trocar((await detalhe()).categorias, id, sentido);
  if (ids) await chamar(`/admin/votacoes/${estado.votacaoId}/ordem-categorias`, { ids }, 'PUT');
}

const categorias = {
  titulo: 'Categorias e cargos', icone: 'lista', permissao: 'votacoes.gerir', precisaVotacao: true,
  async render() {
    const v = await detalhe();
    const e = editavel(v);
    return html`${bloqueio(v)}<div class="barra-acoes">${e && botao('nova', 'Nova categoria', { nome: 'mais', classe: 'btn-primario' })}</div>
      <ol class="lista">${v.categorias.map((c, i) => html`<li class="cartao item">
        <div class="linha-ordem"><span class="numero">${i + 1}</span><div><h3>${c.nome}</h3><p class="suave">${c.vagas} vaga(s) · ${c.max_escolhas > 1 ? `até ${c.max_escolhas} votos por eleitor · ` : ''}${c.candidatos.filter((x) => x.ativo).length} candidato(s) ativo(s)</p></div></div>
        ${e && html`<div class="grupo">
          ${botao('subir', '', { id: c.id, nome: 'cima', titulo: 'Mover para cima', classe: 'btn-pequeno', desligado: i === 0 })}
          ${botao('descer', '', { id: c.id, nome: 'baixo', titulo: 'Mover para baixo', classe: 'btn-pequeno', desligado: i === v.categorias.length - 1 })}
          ${botao('editar', 'Editar', { id: c.id, nome: 'editar', classe: 'btn-pequeno' })}
          ${v.status === 'rascunho' && botao('excluir', '', { id: c.id, nome: 'lixeira', titulo: 'Excluir categoria', classe: 'btn-pequeno' })}
        </div>`}</li>`)}</ol>`;
  },
  acoes: {
    'abrir-livre': abrirLivre,
    nova: () => formularioCategoria(),
    editar: async ({ id }) => formularioCategoria((await detalhe()).categorias.find((c) => c.id === Number(id))),
    subir: ({ id }) => moverCategoria(id, -1),
    descer: ({ id }) => moverCategoria(id, 1),
    excluir: async ({ id }) => {
      if (!(await confirmar({ titulo: 'Excluir categoria', corpo: html`<p>Os candidatos desta categoria também serão removidos.</p>`, botao: 'Excluir', classe: 'btn-perigo' }))) return;
      await chamar(`/admin/categorias/${id}`, undefined, 'DELETE');
    }
  }
};

const plano = (t) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
// Mesma regra do servidor para reconhecer a mesma pessoa em vários cargos.
const chave = (t) => t.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

function formularioPessoa(x, cand) {
  formulario({
    titulo: x ? 'Editar pessoa' : 'Nova pessoa', largo: true,
    campos: [
      { nome: 'foto_id', rotulo: 'Foto', tipo: 'imagem', valor: x?.foto_id },
      { nome: 'nome', rotulo: 'Nome completo', valor: x?.nome, obrigatorio: true },
      { nome: 'nome_exibicao', rotulo: 'Nome de exibição (aparece na urna)', valor: x?.nome_exibicao },
      { nome: 'descricao', rotulo: 'Descrição (opcional)', tipo: 'textarea', valor: x?.descricao },
      { nome: 'nascimento', rotulo: 'Nascimento (somente para desempate)', tipo: 'date', valor: x?.nascimento },
      { nome: 'membresia', rotulo: 'Membro desde (somente para desempate)', tipo: 'date', valor: x?.membresia },
      ...(cand ? [
        { nome: 'principal', rotulo: 'Onde aparece na urna', tipo: 'select', valor: cand.principal, opcoes: [[1, 'Tela principal (até 4 por cargo)'], [0, 'Opção "Outros candidatos"']] },
        { nome: 'ativo', rotulo: 'Candidato ativo neste cargo', tipo: 'checkbox', valor: cand.ativo }] : [])
    ],
    aoEnviar: async ({ principal, ativo, ...d }) => {
      await chamar(x ? `/admin/pessoas/${x.id}` : `/admin/votacoes/${estado.votacaoId}/pessoas`, d, x ? 'PUT' : 'POST');
      if (cand) await chamar(`/admin/candidatos/${cand.id}`, { principal: Number(principal), ativo }, 'PUT');
      aviso('Salvo.');
      recarregar();
    }
  });
}

function formularioLote() {
  formulario({
    titulo: 'Cadastrar várias pessoas', botao: 'Cadastrar',
    campos: [{
      nome: 'lista', rotulo: 'Um nome por linha', tipo: 'textarea', obrigatorio: true,
      exemplo: 'Maria da Silva Santos\nJoão Pereira;Pr. João',
      ajuda: 'Para mudar o nome que aparece na urna, escreva-o depois de ponto e vírgula. Foto e cargo você define depois.'
    }],
    aoEnviar: async (d) => {
      const r = await chamar(`/admin/votacoes/${estado.votacaoId}/pessoas/lote`, d);
      aviso(`${r.novos} pessoa(s) cadastrada(s)${r.ignorados ? `, ${r.ignorados} repetida(s) ignorada(s)` : ''}.`);
      recarregar();
    }
  });
}

// Foto direta no cartão: escolhe o arquivo, recorta e salva.
function enviarFoto(id) {
  const entrada = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
  document.body.append(entrada);
  entrada.addEventListener('cancel', () => entrada.remove());
  entrada.addEventListener('change', async () => {
    const arquivo = entrada.files[0];
    entrada.remove();
    if (!arquivo) return;
    try {
      const dataUrl = await recortar(arquivo, { largura: 600, altura: 750, formato: 'image/jpeg' });
      if (!dataUrl) return;
      const imagem = await chamar('/admin/imagens', { dataUrl });
      await chamar(`/admin/pessoas/${id}`, { foto_id: imagem.id }, 'PUT');
      aviso('Foto atualizada.');
      recarregar();
    } catch (erro) {
      aviso(erro.message, 'erro');
    }
  });
  entrada.click();
}

async function reordenar(id, sentido) {
  const c = (await detalhe()).categorias.find((i) => i.candidatos.some((x) => x.id === Number(id)));
  const ids = trocar(c.candidatos, id, sentido);
  if (ids) await chamar(`/admin/categorias/${c.id}/ordem-candidatos`, { ids }, 'PUT');
}

// Arrastar e soltar: pessoa → cargo, candidato → outro cargo, candidato → lista de pessoas.
function ativarArrastar(quadro) {
  let arrasto = null;
  const limpar = () => {
    quadro.classList.remove('arrastando');
    quadro.querySelectorAll('.sobre, .levantado').forEach((a) => a.classList.remove('sobre', 'levantado'));
  };
  const alvoDe = (ev) => {
    const alvo = ev.target.closest?.('[data-alvo]');
    return arrasto && alvo && (alvo.dataset.alvo === 'cargo' || arrasto.tipo === 'candidato') ? alvo : null;
  };
  quadro.addEventListener('dragstart', (ev) => {
    const c = ev.target.closest?.('[data-arrastar]');
    if (!c) return;
    arrasto = { tipo: c.dataset.arrastar, id: Number(c.dataset.id) };
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', `${arrasto.tipo}:${arrasto.id}`);
    estado.arrastando = Date.now();
    quadro.classList.add('arrastando');
    c.classList.add('levantado');
  });
  quadro.addEventListener('dragend', () => {
    arrasto = null;
    estado.arrastando = 0;
    limpar();
    if (estado.adiado) {
      estado.adiado = false;
      recarregar();
    }
  });
  quadro.addEventListener('dragover', (ev) => {
    const alvo = alvoDe(ev);
    if (!alvo) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    if (!alvo.classList.contains('sobre')) {
      quadro.querySelectorAll('.sobre').forEach((a) => a.classList.remove('sobre'));
      alvo.classList.add('sobre');
    }
  });
  quadro.addEventListener('dragleave', (ev) => {
    const alvo = ev.target.closest?.('[data-alvo]');
    if (alvo && !alvo.contains(ev.relatedTarget)) alvo.classList.remove('sobre');
  });
  quadro.addEventListener('drop', async (ev) => {
    const alvo = alvoDe(ev);
    if (!alvo) return;
    ev.preventDefault();
    const { tipo, id } = arrasto;
    arrasto = null;
    estado.arrastando = 0;
    estado.adiado = false;
    limpar();
    try {
      if (alvo.dataset.alvo === 'pessoas') await chamar(`/admin/candidatos/${id}`, undefined, 'DELETE');
      else if (tipo === 'pessoa') await chamar(`/admin/pessoas/${id}/cargo`, { categoria_id: Number(alvo.dataset.id) });
      else await chamar(`/admin/candidatos/${id}/cargo`, { categoria_id: Number(alvo.dataset.id) }, 'PUT');
    } catch (erro) {
      aviso(erro.message, 'erro');
    }
    recarregar();
  });
  // Alternativa ao arrastar (toque e teclado).
  quadro.addEventListener('change', async (ev) => {
    const s = ev.target.closest?.('[data-colocar]');
    if (!s?.value) return;
    s.disabled = true;
    try {
      await chamar(`/admin/pessoas/${s.dataset.colocar}/cargo`, { categoria_id: Number(s.value) });
      aviso('Pessoa colocada no cargo.');
    } catch (erro) {
      aviso(erro.message, 'erro');
    }
    recarregar();
  });
}

const candidatos = {
  titulo: 'Candidatos', icone: 'pessoas', permissao: 'votacoes.gerir', precisaVotacao: true,
  async render() {
    const v = await detalhe();
    const e = editavel(v);
    const semCargo = v.pessoas.filter((p) => !p.categorias.length);
    const lista = estado.soSemCargo ? semCargo : v.pessoas;
    const cargo = new Map(v.categorias.map((c) => [c.id, c.nome]));
    const porNome = new Map(v.pessoas.map((p) => [chave(p.nome), p]));

    // Espaço para subir a foto direto no cartão.
    const fotoDe_ = (p) => (e
      ? html`<button class="foto-slot ${p.foto_id ? 'tem' : ''}" data-acao="foto" data-id="${p.id}" title="${p.foto_id ? 'Trocar' : 'Adicionar'} foto de ${p.nome_exibicao}" aria-label="${p.foto_id ? 'Trocar' : 'Adicionar'} foto de ${p.nome_exibicao}">
          <img src="${fotoDe(p.foto_id)}" alt="" draggable="false" loading="lazy">${icone('camera')}${!p.foto_id && html`<span>Foto</span>`}</button>`
      : html`<img class="foto-fixa" src="${fotoDe(p.foto_id)}" alt="Foto de ${p.nome}" draggable="false" loading="lazy">`);

    const cartaoPessoa = (p) => html`<article class="pessoa" draggable="${e}" data-arrastar="pessoa" data-id="${p.id}" data-filtro="${plano(`${p.nome} ${p.nome_exibicao}`)}">
      ${fotoDe_(p)}
      <div class="pessoa-texto"><strong>${p.nome_exibicao}</strong><span class="suave">${p.nome}</span>
        <p class="chips">${p.categorias.length ? p.categorias.map((id) => html`<span class="selo selo-azul">${cargo.get(id)}</span>`) : selo(['Sem cargo', 'cinza'])}</p></div>
      ${e && html`<div class="pessoa-acoes">
        <select data-colocar="${p.id}" aria-label="Colocar ${p.nome_exibicao} em um cargo"><option value="">Colocar em…</option>
          ${v.categorias.map((c) => html`<option value="${c.id}" ${(p.categorias.includes(c.id) || (!v.permite_multiplos && p.categorias.length)) && 'disabled'}>${c.nome}</option>`)}</select>
        ${botao('editar-pessoa', '', { id: p.id, nome: 'editar', titulo: `Editar ${p.nome_exibicao}`, classe: 'btn-pequeno' })}
        ${botao('excluir-pessoa', '', { id: p.id, nome: 'lixeira', titulo: `Excluir ${p.nome_exibicao}`, classe: 'btn-pequeno' })}
      </div>`}</article>`;

    const cartaoCandidato = (x, i, todos) => {
      const p = porNome.get(chave(x.nome));
      return html`<article class="cand ${x.ativo ? '' : 'inativo'}" draggable="${e}" data-arrastar="candidato" data-id="${x.id}">
        ${p ? fotoDe_(p) : html`<img class="foto-fixa" src="${fotoDe(x.foto_id)}" alt="Foto de ${x.nome}" draggable="false" loading="lazy">`}
        <div class="cand-texto"><strong>${x.nome_exibicao}</strong><span>${selo(x.principal ? ['Tela principal', 'azul'] : ['Outros', 'cinza'])} ${!x.ativo && selo(['Inativo', 'vermelho'])}</span></div>
        ${e && html`<div class="grupo">
          ${botao('antes', '', { id: x.id, nome: 'cima', titulo: 'Subir na lista', classe: 'btn-pequeno', desligado: i === 0 })}
          ${botao('depois', '', { id: x.id, nome: 'baixo', titulo: 'Descer na lista', classe: 'btn-pequeno', desligado: i === todos.length - 1 })}
          ${botao('editar-candidato', '', { id: x.id, nome: 'editar', titulo: `Editar ${x.nome_exibicao}`, classe: 'btn-pequeno' })}
          ${botao('tirar', '', { id: x.id, nome: 'fechar', titulo: `Tirar ${x.nome_exibicao} deste cargo (continua cadastrado)`, classe: 'btn-pequeno' })}
          ${p && botao('excluir-pessoa', '', { id: p.id, nome: 'lixeira', titulo: `Excluir ${x.nome_exibicao}`, classe: 'btn-pequeno' })}
        </div>`}</article>`;
    };

    const cartaoCargo = (c) => html`<section class="cartao cargo" data-alvo="cargo" data-id="${c.id}" aria-label="Cargo ${c.nome}">
      <header class="cargo-topo">
        <div><h3>${c.nome}</h3><p class="suave">${c.vagas} vaga(s) · ${c.candidatos.filter((x) => x.ativo).length} candidato(s)</p></div>
        ${e && html`<div class="grupo">
          ${botao('editar-cargo', '', { id: c.id, nome: 'editar', titulo: `Editar cargo ${c.nome}`, classe: 'btn-pequeno' })}
          ${botao('excluir-cargo', '', { id: c.id, nome: 'lixeira', titulo: v.status === 'rascunho' ? `Excluir cargo ${c.nome}` : 'Cargos só podem ser excluídos enquanto a votação é rascunho', classe: 'btn-pequeno', desligado: v.status !== 'rascunho' })}
        </div>`}
      </header>
      <div class="cargo-lista">${c.candidatos.length ? c.candidatos.map(cartaoCandidato)
        : html`<p class="cargo-vazio">${e ? 'Arraste uma pessoa para cá' : 'Sem candidatos'}</p>`}</div></section>`;

    return html`${bloqueio(v)}
      <div class="quadro">
        <section class="cartao banco" data-rolagem data-alvo="pessoas" aria-labelledby="t-banco">
          <header class="banco-topo">
            <div><h3 id="t-banco">Pessoas cadastradas</h3><p class="suave">${v.pessoas.length} no total · ${semCargo.length} sem cargo</p></div>
            ${e && html`<div class="grupo">${botao('lote', 'Cadastrar várias', { nome: 'mais', classe: 'btn-primario btn-pequeno' })}${botao('nova', 'Nova pessoa', { classe: 'btn-pequeno' })}</div>`}
          </header>
          ${v.pessoas.length ? html`
            <div class="banco-filtros">
              <label class="busca-pessoa">${icone('busca')}<span class="sr-only">Buscar pessoa</span><input id="busca-pessoa" data-manter type="search" placeholder="Buscar pessoa" autocomplete="off"></label>
              <div class="seg" role="group" aria-label="Mostrar">
                <button data-acao="filtro" data-id="todas" aria-pressed="${!estado.soSemCargo}">Todas</button>
                <button data-acao="filtro" data-id="sem" aria-pressed="${Boolean(estado.soSemCargo)}">Sem cargo</button>
              </div>
            </div>
            ${e && html`<p class="suave">Arraste o cartão até o cargo, ou escolha em "Colocar em…". Toque na foto para enviar a imagem. Arraste de volta para cá para tirar do cargo.</p>`}
            <div class="pessoas">${lista.map(cartaoPessoa)}</div>
            ${!lista.length && html`<p class="suave">Todas as pessoas já têm cargo.</p>`}`
            : html`<p class="suave">Nenhuma pessoa cadastrada. Use "Cadastrar várias" e cole os nomes, um por linha.</p>`}
        </section>
        <div class="cargos-area">
          <header class="cargos-topo"><h3>Cargos</h3>${e && botao('novo-cargo', 'Novo cargo', { nome: 'mais', classe: 'btn-pequeno' })}</header>
          <div class="cargos">${v.categorias.map(cartaoCargo)}</div>
        </div>
      </div>`;
  },
  depois(el) {
    const quadro = el.querySelector('.quadro');
    if (!quadro) return;
    const busca = quadro.querySelector('#busca-pessoa');
    const filtrar = () => quadro.querySelectorAll('.pessoa').forEach((c) => (c.hidden = !c.dataset.filtro.includes(plano(busca.value.trim()))));
    if (busca) {
      busca.addEventListener('input', filtrar);
      filtrar();
    }
    ativarArrastar(quadro);
  },
  acoes: {
    'abrir-livre': abrirLivre,
    filtro: ({ id }) => { estado.soSemCargo = id === 'sem'; },
    nova: () => formularioPessoa(),
    lote: () => formularioLote(),
    foto: ({ id }) => enviarFoto(id),
    'editar-pessoa': async ({ id }) => formularioPessoa((await detalhe()).pessoas.find((p) => p.id === Number(id))),
    'editar-candidato': async ({ id }) => {
      const v = await detalhe();
      const cand = v.categorias.flatMap((c) => c.candidatos).find((x) => x.id === Number(id));
      formularioPessoa(v.pessoas.find((p) => chave(p.nome) === chave(cand.nome)), cand);
    },
    'excluir-pessoa': async ({ id }) => {
      const p = (await detalhe()).pessoas.find((i) => i.id === Number(id));
      const cargos = p.categorias.length ? ` e das ${p.categorias.length} candidatura(s)` : '';
      if (!(await confirmar({ titulo: 'Excluir pessoa', corpo: html`<p><strong>${p.nome_exibicao}</strong> será removida da lista${cargos}.</p>`, botao: 'Excluir', classe: 'btn-perigo' }))) return;
      await chamar(`/admin/pessoas/${id}`, undefined, 'DELETE');
    },
    'novo-cargo': () => formularioCategoria(),
    'editar-cargo': async ({ id }) => formularioCategoria((await detalhe()).categorias.find((c) => c.id === Number(id))),
    'excluir-cargo': async ({ id }) => {
      const c = (await detalhe()).categorias.find((i) => i.id === Number(id));
      const n = c.candidatos.length;
      const aviso_ = n ? ` As ${n} candidatura(s) deste cargo deixam de existir; as pessoas continuam cadastradas.` : '';
      if (!(await confirmar({ titulo: 'Excluir cargo', corpo: html`<p><strong>${c.nome}</strong> será excluído.${aviso_}</p>`, botao: 'Excluir', classe: 'btn-perigo' }))) return;
      await chamar(`/admin/categorias/${id}`, undefined, 'DELETE');
    },
    antes: ({ id }) => reordenar(id, -1),
    depois: ({ id }) => reordenar(id, 1),
    tirar: ({ id }) => chamar(`/admin/candidatos/${id}`, undefined, 'DELETE')
  }
};

export const paginasEleicao = { dashboard, votacoes, categorias, candidatos };
