import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { SITUACOES } from './dominio/apuracao.js';

const AZUL = '#123C8C';
const TINTA = '#1F2633';
const CINZA = '#5E6778';
const LINHA = '#DDE1E9';
const VERDE = '#127A43';
const AMBAR = '#9A5B00';

export async function gerarPdf({ dados, hash, relatorio, imagem, urlValidacao, fuso }) {
  const qr = await QRCode.toBuffer(urlValidacao, { margin: 0, width: 240 });
  const doc = new PDFDocument({
    size: 'A4', margins: { top: 46, bottom: 64, left: 48, right: 48 }, bufferPages: true,
    info: { Title: `Relatório oficial - ${dados.votacao.nome}`, Author: 'Igreja Metodista Livre' }
  });
  const partes = [];
  const pronto = new Promise((ok, falha) => {
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => ok(Buffer.concat(partes)));
    doc.on('error', falha);
  });

  const E = 48;
  const L = doc.page.width - 96;
  const quando = (ms) => (ms ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: fuso }).format(ms) : '-');
  const dia = (iso) => iso.split('-').reverse().join('/');
  const tempo = (ms) => {
    if (ms === null || ms === undefined) return '-';
    const s = Math.round(ms / 1000);
    return [[Math.floor(s / 3600), 'h'], [Math.floor((s % 3600) / 60), 'min'], [s % 60, 's']]
      .filter(([n, u]) => n || u === 's').map(([n, u]) => `${n}${u}`).join(' ');
  };
  const pct = (n) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

  const garantir = (altura) => {
    if (doc.y + altura > doc.page.height - 70) {
      doc.addPage();
      return true;
    }
    return false;
  };
  const escrever = (t, x, y, largura, { tamanho = 9, cor = TINTA, negrito = false, alinhar = 'left' } = {}) =>
    doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamanho).fillColor(cor)
      .text(String(t), x, y, { width: largura, align: alinhar, lineBreak: false, ellipsis: true, height: tamanho * 1.3 });
  const secao = (titulo, reserva = 70) => {
    doc.y += 10;
    garantir(reserva);
    const y = doc.y;
    doc.rect(E, y, L, 20).fill(AZUL);
    escrever(titulo.toUpperCase(), E + 8, y + 6, L - 16, { tamanho: 10, cor: '#FFFFFF', negrito: true });
    doc.y = y + 28;
  };
  const pares = (lista) => {
    for (let i = 0; i < lista.length; i += 2) {
      garantir(30);
      const y = doc.y;
      lista.slice(i, i + 2).forEach(([rotulo, valor], j) => {
        const x = E + j * (L / 2);
        escrever(rotulo, x, y, L / 2 - 10, { tamanho: 8, cor: CINZA });
        escrever(valor || '-', x, y + 11, L / 2 - 10, { tamanho: 10, negrito: true });
      });
      doc.y = y + 30;
    }
  };
  const retrato = (x, y, lado, c) => {
    const dadosImagem = c.foto_id ? imagem(c.foto_id) : null;
    doc.save().roundedRect(x, y, lado, lado, 4).clip();
    doc.rect(x, y, lado, lado).fill('#E4ECFA');
    if (dadosImagem) doc.image(dadosImagem, x, y, { cover: [lado, lado], align: 'center', valign: 'center' });
    else {
      const iniciais = c.nome.split(/\s+/).filter((p) => p.length > 2).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
      escrever(iniciais, x, y + lado / 2 - 5, lado, { tamanho: 10, cor: AZUL, negrito: true, alinhar: 'center' });
    }
    doc.restore();
  };

  const logo = dados.votacao.logo_id ? imagem(dados.votacao.logo_id) : null;
  if (logo) {
    doc.image(logo, E + L / 2 - 32, 42, { fit: [64, 64], align: 'center', valign: 'center' });
    doc.y = 114;
  } else {
    doc.circle(E + L / 2, 74, 30).fill(AZUL);
    escrever('IML', E, 67, L, { tamanho: 16, cor: '#FFFFFF', negrito: true, alinhar: 'center' });
    doc.y = 114;
  }
  doc.font('Helvetica-Bold').fontSize(14).fillColor(AZUL).text('RELATÓRIO OFICIAL DE VOTAÇÃO E APURAÇÃO', E, doc.y, { width: L, align: 'center' });
  doc.fontSize(12).fillColor(TINTA).text('IGREJA METODISTA LIVRE', { width: L, align: 'center' });

  const v = dados.votacao;
  const s = dados.estatisticas;
  secao('Identificação');
  pares([['Votação', v.nome], ['Igreja local', v.igreja], ['Local de realização', v.local], ['Data', dia(v.data)],
    ['Responsável pela votação', v.responsavel], ['Identificador do relatório', relatorio.id]]);

  secao('Estatísticas gerais');
  pares([['Início', quando(v.iniciada_em)], ['Encerramento', quando(v.encerrada_em)],
    ['Duração total', tempo(s.duracaoMs)], ['Média de duração das sessões', tempo(s.mediaMs)],
    ['Sessões iniciadas', s.iniciadas], ['Sessões concluídas', s.concluidas],
    ['Sessões canceladas', s.canceladas], ['Sessões que sofreram interrupção', s.comInterrupcao],
    ['Participantes que concluíram', s.participantes], ['Votos válidos contabilizados', s.votos],
    ['Categorias', s.categorias], ['Candidatos', s.candidatos]].map(([a, b]) => [a, String(b)]));

  secao('Resultados por categoria', 150);
  const colunas = [['Class.', 34], ['Foto', 38], ['Candidato', 148], ['Votos', 38], ['%', 46], ['Gráfico', 95], ['Situação', 100]];
  const cabecalho = () => {
    const y = doc.y;
    let x = E;
    for (const [t, w] of colunas) {
      escrever(t, x + 3, y, w - 6, { tamanho: 8, cor: CINZA, negrito: true });
      x += w;
    }
    doc.moveTo(E, y + 12).lineTo(E + L, y + 12).strokeColor(LINHA).stroke();
    doc.y = y + 16;
  };
  for (const c of dados.categorias) {
    garantir(100);
    const titulo = () => {
      const y = doc.y;
      escrever(`${c.nome} - ${c.vagas} vaga(s) - ${c.total} voto(s) válido(s)`, E, y, L, { tamanho: 11, cor: AZUL, negrito: true });
      doc.y = y + 18;
      cabecalho();
    };
    titulo();
    for (const x of c.candidatos) {
      if (garantir(38)) titulo();
      const y = doc.y;
      const cor = x.situacao === 'eleito' ? VERDE : x.situacao === 'empate' ? AMBAR : CINZA;
      let px = E;
      const celula = (i, desenhar) => {
        desenhar(px + 3, colunas[i][1] - 6);
        px += colunas[i][1];
      };
      celula(0, (a, w) => escrever(`${x.posicao}º`, a, y + 10, w, { negrito: true }));
      celula(1, (a) => retrato(a, y, 30, x));
      celula(2, (a, w) => escrever(x.nome, a, y + 10, w, { negrito: x.situacao === 'eleito' }));
      celula(3, (a, w) => escrever(x.votos, a, y + 10, w));
      celula(4, (a, w) => escrever(pct(x.percentual), a, y + 10, w));
      celula(5, (a, w) => {
        doc.rect(a, y + 10, w, 9).fill('#EDEFF3');
        if (x.percentual) doc.rect(a, y + 10, (w * x.percentual) / 100, 9).fill(x.situacao === 'eleito' ? VERDE : AZUL);
      });
      celula(6, (a, w) => {
        const rotulo = x.situacao === 'empate' ? 'EMPATE' : x.situacao === 'eleito' ? 'ELEITO(A)' : 'Não eleito';
        escrever(rotulo, a, y + (x.desempate ? 5 : 10), w, { cor, negrito: x.situacao !== 'nao_eleito' });
        if (x.desempate) escrever(`Desempate: ${x.desempate}`, a, y + 18, w, { tamanho: 6.5, cor: CINZA });
      });
      doc.y = y + 36;
    }
    if (c.empate) {
      escrever(SITUACOES.empate.toUpperCase(), E, doc.y, L, { cor: AMBAR, negrito: true });
      doc.y += 14;
    }
    doc.y += 10;
  }

  secao('Resultado consolidado - eleitos', 120);
  for (const c of dados.categorias) {
    const eleitos = c.candidatos.filter((x) => x.situacao === 'eleito')
      .map((x) => `${x.nome} (${x.votos} voto(s), ${pct(x.percentual)})`);
    if (c.empate) eleitos.push('Empate - aguardando desempate');
    for (const [i, t] of (eleitos.length ? eleitos : ['Sem eleito']).entries()) {
      const altura = Math.max(i ? 11 : doc.font('Helvetica-Bold').fontSize(9).heightOfString(c.nome, { width: 200 }),
        doc.font('Helvetica').fontSize(9).heightOfString(t, { width: L - 208 }));
      garantir(altura + 14);
      const y = doc.y;
      if (!i) doc.font('Helvetica-Bold').fontSize(9).fillColor(TINTA).text(c.nome, E, y, { width: 200 });
      doc.font('Helvetica').fontSize(9).fillColor(TINTA).text(t, E + 208, y, { width: L - 208 });
      doc.moveTo(E, y + altura + 5).lineTo(E + L, y + altura + 5).strokeColor(LINHA).stroke();
      doc.y = y + altura + 11;
    }
  }

  secao('Validação do documento', 330);
  let y = doc.y;
  doc.image(qr, E + L - 92, y, { width: 92 });
  for (const [rotulo, valor] of [['Emitido em', `${quando(relatorio.emitido_em)} por ${relatorio.emitido_por}`],
    ['Código de verificação', relatorio.verificacao]]) {
    escrever(rotulo, E, y, 380, { tamanho: 8, cor: CINZA });
    escrever(valor, E, y + 11, 380, { tamanho: 10, negrito: true });
    y += 30;
  }
  escrever('SHA-256 da apuração', E, y, 380, { tamanho: 8, cor: CINZA });
  doc.font('Courier').fontSize(7.5).fillColor(TINTA).text(hash, E, y + 11, { width: 385 });
  doc.font('Helvetica').fontSize(7.5).fillColor(CINZA).text(`Consulta: ${urlValidacao}`, E, y + 26, { width: 385 });
  y += 118;
  for (const nome of ['Presidente da votação', 'Secretário(a)', 'Comissão eleitoral']) {
    doc.moveTo(E + 90, y).lineTo(E + L - 90, y).strokeColor(TINTA).stroke();
    escrever(nome, E, y + 5, L, { alinhar: 'center' });
    y += 52;
  }

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const margem = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const base = doc.page.height - 40;
    doc.moveTo(E, base - 8).lineTo(E + L, base - 8).strokeColor(LINHA).stroke();
    escrever(`Igreja Metodista Livre - ${v.igreja} - ${relatorio.id}`, E, base, L - 90, { tamanho: 8, cor: CINZA });
    escrever(`Página ${i + 1} de ${count}`, E + L - 90, base, 90, { tamanho: 8, cor: CINZA, alinhar: 'right' });
    doc.page.margins.bottom = margem;
  }

  doc.end();
  return pronto;
}
