import { html, icone, selo, logoDe } from '../comum.js';
import { estado, chamar, aviso, formulario, vazio, botao, fmt } from './nucleo.js';

const recarregar = () => estado.atualizar();
const PAPEIS = [['admin', 'Administrador'], ['mesario', 'Mesário'], ['apresentacao', 'Apresentação']];

export function alterarSenha() {
  formulario({
    titulo: 'Alterar minha senha',
    campos: [{ nome: 'atual', rotulo: 'Senha atual', tipo: 'password', obrigatorio: true, total: true },
      { nome: 'nova', rotulo: 'Nova senha (mínimo 8 caracteres)', tipo: 'password', obrigatorio: true, total: true }],
    aoEnviar: async (d) => { await chamar('/auth/senha', d); aviso('Senha alterada.'); }
  });
}

function formularioUsuario(u) {
  formulario({
    titulo: u ? `Editar ${u.login}` : 'Novo usuário',
    campos: [
      { nome: 'nome', rotulo: 'Nome', valor: u?.nome, obrigatorio: true },
      ...(u ? [] : [{ nome: 'login', rotulo: 'Usuário de acesso', obrigatorio: true }]),
      { nome: 'papel', rotulo: 'Perfil', tipo: 'select', valor: u?.papel ?? 'mesario', opcoes: PAPEIS },
      { nome: 'senha', rotulo: u ? 'Nova senha (opcional)' : 'Senha (mínimo 8 caracteres)', tipo: 'password', obrigatorio: !u },
      ...(u ? [{ nome: 'ativo', rotulo: 'Usuário ativo', tipo: 'checkbox', valor: u.ativo }] : [])
    ],
    aoEnviar: async (d) => {
      await chamar(u ? `/admin/usuarios/${u.id}` : '/admin/usuarios', d, u ? 'PUT' : 'POST');
      aviso('Usuário salvo.');
      recarregar();
    }
  });
}

const configuracoes = {
  titulo: 'Configurações', icone: 'ajustes', permissao: 'config.gerir',
  async render() {
    const [c, usuarios] = await Promise.all([chamar('/admin/configuracoes'), chamar('/admin/usuarios')]);
    estado.usuarios = usuarios;
    return html`
      <section class="cartao"><h3>Identidade institucional</h3>
        <div class="campo-imagem"><img class="previa-logo" src="${logoDe(c.logo_id)}" alt="Logo atual">
          <div><p>${c.igreja ?? 'Igreja Metodista Livre'}</p><p class="suave">Envie a logo oficial. Ela aparece no painel, na urna, no telão e no PDF.</p>
          ${botao('identidade', 'Alterar logo e igreja', { nome: 'editar', classe: 'btn-primario' })}</div></div>
      </section>
      <section class="cartao"><h3>Usuários e permissões</h3>
        <div class="barra-acoes">${botao('novo', 'Novo usuário', { nome: 'mais' })}</div>
        <div class="rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Ações</th></tr></thead>
          <tbody>${usuarios.map((u) => html`<tr><td data-r="Nome">${u.nome}</td><td data-r="Usuário">${u.login}</td><td data-r="Perfil">${Object.fromEntries(PAPEIS)[u.papel]}</td>
            <td data-r="Situação">${selo(u.ativo ? ['Ativo', 'verde'] : ['Inativo', 'cinza'])}</td><td data-r="Ações">${botao('editar', 'Editar', { id: u.id, classe: 'btn-pequeno' })}</td></tr>`)}</tbody></table></div>
      </section>
      <section class="cartao"><h3>Backup do banco de dados</h3>
        <p class="suave">Cópias automáticas são gravadas no servidor no início e no encerramento. O download fica bloqueado durante uma votação.</p>
        <p class="grupo"><a class="btn" href="/api/admin/backup">${icone('baixar')} Baixar backup</a></p>
      </section>`;
  },
  acoes: {
    novo: () => formularioUsuario(),
    editar: ({ id }) => formularioUsuario(estado.usuarios.find((u) => u.id === Number(id))),
    async identidade() {
      const c = await chamar('/admin/configuracoes');
      formulario({
        titulo: 'Identidade institucional',
        campos: [{ nome: 'logo_id', rotulo: 'Logo oficial', tipo: 'imagem', logo: true, valor: c.logo_id },
          { nome: 'igreja', rotulo: 'Nome da igreja local', valor: c.igreja, total: true }],
        aoEnviar: async (d) => { await chamar('/admin/configuracoes', d, 'PUT'); location.reload(); }
      });
    }
  }
};

const auditoria = {
  titulo: 'Registros de auditoria', icone: 'escudo', permissao: 'auditoria.ver',
  async render() {
    const a = await chamar('/admin/auditoria');
    if (!a.registros.length) return vazio('Sem registros', 'As ações administrativas aparecerão aqui.');
    return html`<p>${selo(a.integra ? ['Cadeia de registros íntegra', 'verde'] : ['Registros adulterados', 'vermelho'])}</p>
      <section class="cartao"><div class="rolagem"><table class="tabela"><thead><tr><th>Data e hora</th><th>Usuário</th><th>Ação</th><th>Detalhes</th><th>IP</th></tr></thead>
      <tbody>${a.registros.map((r) => html`<tr><td data-r="Data">${fmt.dataHora(r.em)}</td><td data-r="Usuário">${r.usuario}</td><td data-r="Ação"><code>${r.acao}</code></td>
        <td data-r="Detalhes" class="quebra">${r.detalhes === '{}' ? '—' : r.detalhes}</td><td data-r="IP">${r.ip || '—'}</td></tr>`)}</tbody></table></div></section>`;
  }
};

export const paginasSistema = { configuracoes, auditoria };
