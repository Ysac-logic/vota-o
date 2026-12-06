import { html, selo, SESSAO } from '../comum.js';
import { estado, pode, votacaoAtual, fechada, chamar, aviso, confirmar, informar, formulario, vazio, botao, fmt } from './nucleo.js';

const recarregar = () => estado.atualizar();

function mostrarPareamento(codigo) {
  informar('Parear urna', html`<p>No tablet ou computador que será a urna, abra <strong>${location.origin}/urna</strong> e digite:</p>
    <p class="codigo-grande">${codigo}</p><p class="suave">Válido por 15 minutos e para um único aparelho.</p>`);
}

async function abaSessoes(v) {
  const sessoes = await chamar(`/admin/votacoes/${v.id}/sessoes`);
  return html`
    <section class="cartao"><h3>Sessões</h3>
      <p class="suave">Cada eleitor toca em INICIAR SESSÃO na própria urna. O sistema não registra nem exibe as escolhas de uma sessão.</p>
      ${sessoes.length ? html`<div class="rolagem"><table class="tabela">
        <thead><tr><th>Sessão</th><th>Urna</th><th>Início</th><th>Conclusão</th><th>Duração</th><th>Categorias</th><th>Situação</th><th>Ações</th></tr></thead>
        <tbody>${sessoes.map((s) => html`<tr>
          <td data-r="Sessão"><strong>${s.codigo}</strong></td><td data-r="Urna">${s.urna ?? '—'}</td>
          <td data-r="Início">${fmt.hora(s.iniciada_em)}</td><td data-r="Conclusão">${s.status === 'cancelada' ? '—' : fmt.hora(s.encerrada_em)}</td>
          <td data-r="Duração">${s.status === 'andamento' ? html`<span data-desde="${s.iniciada_em}">…</span>` : fmt.duracao(s.duracao)}</td>
          <td data-r="Categorias">${s.feitas} / ${s.total}</td><td data-r="Situação">${selo(SESSAO[s.status])}</td>
          <td data-r="Ações">${['autorizada', 'andamento', 'interrompida'].includes(s.status) ? html`<div class="grupo">
            ${botao('transferir', 'Transferir', { id: s.id, classe: 'btn-pequeno' })}${botao('cancelar', 'Cancelar', { id: s.id, classe: 'btn-pequeno' })}</div>` : '—'}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="suave">Nenhuma sessão registrada.</p>`}
    </section>`;
}

async function abaParticipantes(v) {
  const lista = await chamar(`/admin/votacoes/${v.id}/participantes`);
  const aberta = !fechada(v);
  const presentes = lista.filter((p) => p.presente_em).length;
  return html`<div class="barra-acoes">
      ${aberta && botao('adicionar', 'Cadastrar participantes', { nome: 'mais', classe: 'btn-primario' })}
      ${fechada(v) && pode('usuarios.gerir') && lista.length > 0 && botao('anonimizar', 'Anonimizar dados (LGPD)', { nome: 'escudo' })}
    </div>
    <section class="cartao"><h3>Controle de presença</h3><p class="suave">${lista.length} habilitado(s) · ${presentes} presente(s)</p>
      ${lista.length ? html`<label class="campo">Buscar<input type="search" id="busca-participante" data-manter placeholder="Nome ou documento"></label>
        <div class="rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Documento</th><th>Presença</th><th>Ações</th></tr></thead>
        <tbody>${lista.map((p) => html`<tr data-filtro="${`${p.nome} ${p.documento}`.toLowerCase()}">
          <td data-r="Nome"><strong>${p.nome}</strong></td><td data-r="Documento">${p.documento || '—'}</td>
          <td data-r="Presença">${aberta ? botao(p.presente_em ? 'ausente' : 'presente', p.presente_em ? 'Presente' : 'Marcar', { id: p.id, classe: `btn-pequeno ${p.presente_em ? 'btn-sucesso' : ''}` }) : p.presente_em ? 'Presente' : '—'}</td>
          <td data-r="Ações"><div class="grupo">${aberta && ['sem', 'ativa'].includes(p.situacao) && botao('remover', '', { id: p.id, nome: 'lixeira', titulo: 'Excluir participante', classe: 'btn-pequeno' })}</div></td>
        </tr>`)}</tbody></table></div>` : html`<p class="suave">Nenhum participante cadastrado. O cadastro prévio é opcional.</p>`}
    </section>`;
}

async function abaUrnas() {
  const urnas = await chamar('/admin/urnas');
  const gerir = pode('urnas.gerir');
  return html`<div class="barra-acoes">${gerir && botao('novaurna', 'Nova urna', { nome: 'mais', classe: 'btn-primario' })}<a class="btn" href="/urna" target="_blank" rel="noopener">Abrir tela da urna</a></div>
    ${urnas.length ? html`<div class="lista">${urnas.map((u) => html`<article class="cartao item">
      <div><h3>${u.nome}</h3><p>${selo(u.online ? ['Conectada', 'verde'] : u.pareada ? ['Sem sinal', 'ambar'] : ['Não pareada', 'cinza'])} ${u.sessao && html`Sessão ${u.sessao.codigo}`}</p></div>
      ${gerir && html`<div class="grupo">${botao('parear', 'Novo pareamento', { id: u.id, classe: 'btn-pequeno' })}${botao('desativar', 'Desativar', { id: u.id, classe: 'btn-pequeno' })}</div>`}
    </article>`)}</div>` : vazio('Nenhuma urna', 'Cadastre cada tablet ou computador que será utilizado para votar.')}`;
}

const sim = (titulo, texto, botaoTexto) => confirmar({ titulo, corpo: html`<p>${texto}</p>`, botao: botaoTexto, classe: 'btn-perigo' });

export const sessoes = {
  titulo: 'Controle de sessões', icone: 'monitor', permissao: 'sessoes.gerir', precisaVotacao: true,
  async render() {
    const v = votacaoAtual();
    const abas = [['sessoes', 'Sessões'], ['participantes', 'Participantes'], ['urnas', 'Urnas']];
    const corpo = await { sessoes: abaSessoes, participantes: abaParticipantes, urnas: abaUrnas }[estado.aba](v);
    return html`<nav class="abas">${abas.map(([k, r]) => html`<button data-acao="aba" data-id="${k}" aria-current="${estado.aba === k}">${r}</button>`)}</nav>${corpo}`;
  },
  depois(el) {
    const busca = el.querySelector('#busca-participante');
    if (!busca) return;
    const filtrar = () => el.querySelectorAll('[data-filtro]').forEach((tr) => (tr.hidden = !tr.dataset.filtro.includes(busca.value.toLowerCase())));
    busca.addEventListener('input', filtrar);
    filtrar();
  },
  acoes: {
    aba: ({ id }) => { estado.aba = id; },
    async cancelar({ id }) {
      if (!(await sim('Cancelar sessão', 'Os votos parciais desta sessão serão descartados.', 'Cancelar sessão'))) return;
      await chamar(`/admin/sessoes/${id}/cancelar`, {});
      aviso('Sessão cancelada.');
    },
    async transferir({ id }) {
      const livres = (await chamar('/admin/urnas')).filter((u) => u.pareada && !u.sessao);
      if (!livres.length) return aviso('Não há urna livre para transferência.', 'erro');
      formulario({
        titulo: 'Transferir sessão', botao: 'Transferir',
        campos: [{ nome: 'urna_id', rotulo: 'Urna de destino', tipo: 'select', opcoes: livres.map((u) => [u.id, u.nome]), total: true }],
        aoEnviar: async (d) => { await chamar(`/admin/sessoes/${id}/transferir`, d); recarregar(); }
      });
    },
    adicionar() {
      formulario({
        titulo: 'Cadastrar participantes', botao: 'Cadastrar',
        campos: [{ nome: 'lista', rotulo: 'Um participante por linha', tipo: 'textarea', obrigatorio: true, exemplo: 'Nome completo;documento (opcional)', ajuda: 'Informe apenas os dados necessários (LGPD).' }],
        aoEnviar: async (d) => {
          const r = await chamar(`/admin/votacoes/${estado.votacaoId}/participantes`, d);
          aviso(`${r.novos} cadastrado(s)${r.ignorados ? `, ${r.ignorados} repetido(s) ignorado(s)` : ''}.`);
          recarregar();
        }
      });
    },
    presente: ({ id }) => chamar(`/admin/participantes/${id}/presenca`, { presente: true }, 'PUT'),
    ausente: ({ id }) => chamar(`/admin/participantes/${id}/presenca`, { presente: false }, 'PUT'),
    async remover({ id }) {
      if (await sim('Excluir participante', 'Esta pessoa sai da lista de presença.', 'Excluir')) await chamar(`/admin/participantes/${id}`, undefined, 'DELETE');
    },
    async anonimizar() {
      if (await sim('Anonimizar participantes', 'Nomes e documentos serão apagados de forma definitiva.', 'Anonimizar')) {
        await chamar(`/admin/votacoes/${estado.votacaoId}/anonimizar`, {});
      }
    },
    novaurna() {
      formulario({
        titulo: 'Nova urna', botao: 'Criar',
        campos: [{ nome: 'nome', rotulo: 'Identificação (ex.: Urna 1 - Tablet)', obrigatorio: true, total: true }],
        aoEnviar: async (d) => { const u = await chamar('/admin/urnas', d); recarregar(); setTimeout(() => mostrarPareamento(u.codigo)); }
      });
    },
    async parear({ id }) {
      if (!(await sim('Novo pareamento', 'O aparelho pareado atualmente será desconectado.', 'Gerar código'))) return;
      mostrarPareamento((await chamar(`/admin/urnas/${id}/parear`, {})).codigo);
    },
    async desativar({ id }) {
      if (await sim('Desativar urna', 'O aparelho deixará de funcionar como urna.', 'Desativar')) await chamar(`/admin/urnas/${id}`, undefined, 'DELETE');
    }
  }
};
