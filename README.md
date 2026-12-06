# Votação eletrônica — Igreja Metodista Livre

Painel administrativo, urna eletrônica e apresentação de resultados em um único servidor.
Tecnologias: Node.js, Express, SQLite embutido no Node, SSE (tempo real) e HTML/CSS/JavaScript sem etapa de build.

## 1. Instalação

Requisito: **Node.js 24 ou superior**.

```
npm install
```

## 2. Demonstração (dados fictícios)

```
npm run demo
```

Abra `http://localhost:3000`. Usuários `admin`, `mesario` e `telao`, senha `demo12345`.
Abra `/urna` em qualquer aparelho para usá-lo como urna. Os dados ficam em `dados-demo/`, separados da produção.
Para recomeçar, apague essa pasta. Não use a demonstração em eleição real.

## 3. Produção

1. Copie `.env.example` para `.env` e ajuste.
2. Crie o administrador: `npm run criar-admin -- admin "uma-senha-forte"`
3. Inicie: `npm start`

O banco (`dados/urna.db`) e as tabelas são criados automaticamente a partir de `server/migrations/`.
Sem `CHAVE_SECRETA`, uma chave é gerada em `dados/chave.key`. **Se a chave for perdida, a integridade da apuração não poderá ser verificada.**

| Variável | Função |
|---|---|
| `PORTA`, `HOST` | endereço do servidor |
| `DADOS_DIR` | pasta do banco, chave e backups |
| `CHAVE_SECRETA` | segredo de cifra e assinatura |
| `URL_PUBLICA` | endereço usado nos QR Codes |
| `COOKIE_SEGURO` | `true` quando houver HTTPS |
| `CONFIAR_PROXY` | `true` somente atrás de proxy reverso |
| `TLS_CERT`, `TLS_KEY` | HTTPS direto pelo Node |
| `ADMIN_USUARIO`, `ADMIN_SENHA` | primeiro administrador, se o banco estiver vazio |
| `SESSAO_SEM_SINAL_SEG` | tempo sem sinal até a sessão ficar "interrompida" |
| `FUSO` | fuso horário do PDF |

## 4. Publicação

### Rede local da igreja (recomendado)

Um computador executa o servidor; tablets, celulares e o computador do telão acessam `http://IP-DO-SERVIDOR:3000` pela mesma rede Wi-Fi. Não depende de internet.

- Defina `URL_PUBLICA=http://IP-DO-SERVIDOR:3000` e fixe o IP no roteador.
- Libere a porta no firewall do Windows.
- Use uma rede Wi-Fi exclusiva, com senha, e um no-break no servidor.
- Use HTTPS (certificado local em `TLS_CERT`/`TLS_KEY`, por exemplo gerado com `mkcert`). Sem HTTPS as senhas trafegam sem cifra na rede e o bloqueio de suspensão da tela não funciona.

### Servidor na internet

Qualquer serviço que execute Node 24 com **disco persistente** e **uma única instância** (VPS, Render, Railway, Fly.io). Coloque atrás de HTTPS e defina `COOKIE_SEGURO=true`, `CONFIAR_PROXY=true` e `URL_PUBLICA`.
Exemplo com Caddy:

```
urna.suaigreja.org {
  reverse_proxy 127.0.0.1:3000
}
```

Não use hospedagem sem disco persistente (serverless): o banco seria perdido.

### Railway

1. Novo projeto › Deploy from GitHub repo. O Railway detecta o Node 24 e executa `npm start`.
2. Adicione um **Volume** montado em `/data` e mantenha **1 réplica**.
3. Em Variables:

```
DADOS_DIR=/data
CHAVE_SECRETA=<texto longo e fixo; guarde uma cópia>
COOKIE_SEGURO=true
CONFIAR_PROXY=true
URL_PUBLICA=https://<seu-dominio>.up.railway.app
ADMIN_USUARIO=admin
ADMIN_SENHA=<senha forte>
```

4. Em Settings › Networking, gere o domínio público. O administrador é criado no primeiro início, com o banco vazio.

## 5. Como conduzir uma eleição

| Passo | Onde |
|---|---|
| 1. Enviar a logo oficial e criar usuários | Configurações |
| 2. Criar a votação e o critério de desempate | Votações |
| 3. Ajustar cargos, vagas e ordem | Categorias e cargos |
| 4. Cadastrar as pessoas (várias de uma vez), adicionar fotos e arrastar cada cartão para o cargo (até 4 principais por cargo) | Candidatos |
| 5. Cadastrar participantes (opcional) | Controle de sessões › Participantes |
| 6. Abrir `/urna` em cada celular, tablet ou computador (sem pareamento nem código; aparecem sozinhos na lista) | Controle de sessões › Urnas |
| 7. Iniciar a votação | Dashboard |
| 8. Cada eleitor toca em "INICIAR SESSÃO" e vota; ao final a urna volta à tela inicial | `/urna` |
| 9. Encerrar (exige digitar `ENCERRAR` e a senha) | Dashboard |
| 10. Abrir `/apresentacao` no telão e clicar em "Apresentar resultados" | Resultados |
| 11. Emitir PDF e CSV | Relatórios |

Teclado no telão: setas mudam de categoria, espaço pausa/reproduz, `R` repete, `F` tela cheia.
Clique uma vez na tela do telão para liberar o áudio.

| Perfil | Acesso |
|---|---|
| Administrador | tudo |
| Mesário | dashboard, sessões e participantes |
| Apresentação | telão e controle da apresentação |

### Problemas durante a votação

- **Urna sem rede:** o voto não avança sem confirmação do servidor; o reenvio não duplica.
- **Urna recarregada, fechada ou reconectada:** o aparelho é reconhecido pelo cookie e pelo IP; a urna oferece "Continuar de onde parou" ou "Reiniciar do começo". Os votos só são contabilizados ao concluir a sessão.
- **Votos por categoria:** configurável em Categorias (Ecônomo: até 3 candidatos por eleitor).
- **Aparelho com defeito:** "Transferir" a sessão para outra urna, ou "Cancelar" (votos parciais são descartados).
- **Eleitor saiu no meio da votação:** "Cancelar" a sessão em Controle de sessões antes que outra pessoa use a urna.

A urna não identifica o eleitor nem impede que alguém vote duas vezes. Mantenha uma pessoa responsável por supervisionar o acesso.

## 6. Rotas

| Rota | Ambiente |
|---|---|
| `/admin` | painel administrativo |
| `/urna` | urna eletrônica (somente paisagem) |
| `/apresentacao` | resultados para telão |
| `/validar` | validação pública de relatório |

## 7. Segurança, sigilo e LGPD

- Senhas com scrypt, cookies `HttpOnly`/`SameSite=Strict`, token CSRF, CSP, limite de tentativas e consultas parametrizadas.
- Escolhas de sessões abertas ficam cifradas (AES-256-GCM). Na conclusão, viram votos sem sessão, participante, urna ou horário, tudo em uma transação.
- Gatilhos no banco impedem alterar ou excluir votos, apuração, auditoria e sessões concluídas, e alterar a configuração após o início.
- Nenhuma rota entrega votos por candidato antes do encerramento.
- A apuração é gravada com SHA-256 e assinatura HMAC; a auditoria é encadeada por hash.
- Colete apenas nome e, se necessário, um identificador. Após a eleição, use "Anonimizar dados".

### Limites que a comissão eleitoral deve conhecer

- Quem tem acesso ao computador do servidor (arquivos e chave) tem poder total sobre os dados: poderia ler parciais, as escolhas de uma sessão ainda aberta ou refazer o banco. Restrinja o acesso físico e a conta do sistema operacional.
- Com pouquíssimos participantes, o próprio resultado pode revelar escolhas.
- O sistema não passou por auditoria de segurança independente.

## 8. Backup

Cópias automáticas no início e no encerramento ficam em `dados/backups/`. Manual: `npm run backup`.
Guarde a chave separadamente. Para restaurar: pare o servidor, substitua `dados/urna.db` pela cópia e apague `urna.db-wal` e `urna.db-shm`.

## 9. Testes

```
npm test          # regras de negócio, segurança e apuração
npm run test:e2e  # fluxo completo no Microsoft Edge
```

Para usar o Chrome: defina `NAVEGADOR=chrome`. As capturas das nove resoluções ficam em `test-results-telas/`.

### Homologação antes do uso real

Os testes de tela usam emulação. Antes da eleição, faça uma votação de ensaio com os aparelhos reais (Android, iPad, celulares, televisão), conferindo toque, som, tela cheia, rotação, impressão do PDF e queda do Wi-Fi.
No iPhone o navegador não permite tela cheia nem travar a rotação; a tela "Gire seu celular" continua valendo.

## 10. Estrutura

```
server/            servidor, regras (dominio/), PDF e migrations
public/            telas (admin, urna, telão, validação)
scripts/           demonstração, administrador e backup
tests/             testes automatizados
```
