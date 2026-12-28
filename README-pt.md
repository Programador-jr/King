#  King Bot

[English](README.md) | **Português**

Um bot de Discord gratuito com música, web player, quiz de música, moderação, tickets, economia com lojas e jogos de cassino, tudo gerenciado por um painel web.

**Site:** https://kingbot.shardweb.app

![Discord.js](https://img.shields.io/badge/discord.js-v14.29.0-blue?style=flat-square&logo=discord)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-green?style=flat-square&logo=node.js)
![Licença](https://img.shields.io/badge/licença-MIT-yellow?style=flat-square)
![Versão](https://img.shields.io/badge/versão-7.0.0-orange?style=flat-square)

##  Índice

- [Funcionalidades](#-funcionalidades)
- [Stack Tecnológico](#-stack-tecnológico)
- [Instalação](#-instalação)
- [Configuração](#-configuração)
- [Como Usar](#-como-usar)
- [Comandos](#-comandos)
- [Dashboard](#-dashboard)
- [Segurança](#-segurança)
- [Contribuindo](#-contribuindo)
- [Suporte](#-suporte)

##  Funcionalidades

###  **Música**
- **Reprodução pelo Lavalink**, com vários nós e troca automática quando um cai
- **Links do YouTube, Spotify e SoundCloud**, além da busca por nome
- **Painel do player no Discord** com botões e a capa do álbum em forma de disco
- **Fila infinita** que continua com músicas relacionadas quando a fila acaba
- **Playlists salvas**, pessoais ou do servidor
- **Modo 24/7**, ou uma contagem visível antes de o bot sair do canal de voz
- **Votação para pular** quando há mais gente ouvindo; quem está sozinho com o bot tem controle total
- **Letras, filtros, bass boost personalizado, avanço, repetição e embaralhamento**

###  **Web Player**
- **Catálogo do Deezer**: mais tocadas, artistas, álbuns, playlists e busca com sugestões
- **Neste aparelho**: músicas inteiras no navegador pelo player oficial do YouTube, sem entrar em canal de voz
- **No canal de voz**: controla o que o bot toca no servidor, com a fila compartilhada por todos
- **Letra sincronizada**, fila reordenada ao arrastar, músicas relacionadas e suas playlists salvas

###  **Jogos de Música**
- **Quiz de música no site**: música do dia, treino e ranking
- **Adivinhe a música no Discord**: temas, dicas e King Coins para quem acertar primeiro

###  **Moderação**
- **Comandos de banir, expulsar, silenciar, avisar, trancar, modo lento e limpar**
- **Casos numerados** com histórico por membro, e apelações enviadas por quem foi punido
- **AutoMod**: spam, links, convites, palavras proibidas e contas novas, com penalidades progressivas

###  **Tickets**
- **Painéis criados pelo site**, com categorias e cargos de suporte
- **Transcrições**, fechamento e reabertura, e registros

###  **Economia**
- **King Coins** ganhas com recompensa diária, missões, conquistas, jogos e votos no Top.gg
- **Loja global** com títulos, emblemas e banners organizados por raridade
- **Loja do servidor**, em que cada servidor vende os próprios cargos
- **Perfis, rankings, presentes e transferências**, no Discord e no site
- **Cassino**: blackjack, minas, roleta e slots, com limite diário

###  **Painel Web**
- **Login com Discord OAuth2** e sessões guardadas no MongoDB
- **Configurações do servidor, AutoMod, tickets, loja e fila de música ao vivo** no mesmo lugar
- **Registro de auditoria** das alterações feitas no painel
- **Página pública de status** com 90 dias de histórico por componente
- **Interface responsiva**, com avisos empilhados e suporte a movimento reduzido

###  **Segurança**
- **Proteção CSRF, limites de requisições e cabeçalhos de segurança** no painel
- **Acesso por cargo** às ações do servidor e dos tickets
- **Webhooks do Top.gg verificados**
- **Segredos somente em variáveis de ambiente**, ocultados nos logs de erro

##  Stack Tecnológico

| Componente | Tecnologia | Versão |
|-----------|-----------|---------|
| **Runtime** | Node.js | >= 22.12.0 |
| **Biblioteca Discord** | discord.js | v14.29.0 |
| **Sistema de Música** | Lavalink Client | v2.11.3 |
| **Framework Web** | Express | v5.3.0 |
| **Motor de Templates** | EJS | v7.0.2 |
| **Banco de Dados** | MongoDB + Mongoose | v9.13.7 |
| **Armazenamento de Sessão** | express-session + connect-mongo | v1.19.0 / v6.0.0 |
| **Autenticação** | Passport (Discord) | v0.7.0 |
| **Segurança** | Helmet | v9.0.0 |
| **Fontes de Mídia** | Lavalink, youtubei.js, API do Deezer | youtubei.js v18.3.0 |

##  Instalação

### Pré-requisitos
- Node.js >= 22.12.0
- npm ou yarn
- MongoDB (local ou Atlas)
- Discord Bot Token
- (Opcional) Credenciais de API Spotify
- (Opcional) Servidor Lavalink para música

### Clonar & Instalar

```bash
# Clonar o repositório
git clone https://github.com/Programador-jr/King.git
cd King

# Instalar dependências
npm install

# Copiar template de ambiente
cp .env.example .env

# Editar .env com suas credenciais
nano .env
```

## Integração local com Lavalink

O serviço Lavalink está no repositório separado [King-Lavalink](https://github.com/Programador-jr/King-Lavalink). Siga o README desse repositório para instalar o Java, preparar o servidor e ativar o plugin oficial `youtube-source`.

Para conectar uma cópia local deste bot ao seu Lavalink local, configure estas variáveis no `.env` do King, usando a mesma senha definida em `King-Lavalink/application.yml`:

```env
LAVALINK_LOCAL=true
LAVALINK_HOST=127.0.0.1
LAVALINK_PORT=2333
LAVALINK_SECURE=false
LAVALINK_PASSWORD=SENHA_DO_APPLICATION_YML
```

Com `LAVALINK_LOCAL=true`, o bot seleciona somente o nó local e ignora `botconfig/lavalink.json`. Remova ou defina como `false` essa variável para continuar usando a lista de nós configurada, como antes. Não publique a senha nem use essa configuração local na hospedagem de produção.

##  Configuração

### Variáveis de Ambiente (`.env`)

```env
# ============================================
# DISCORD BOT
# ============================================
TOKEN=SEU_TOKEN_DO_BOT_AQUI
PREFIX=k

# ============================================
# BANCO DE DADOS
# ============================================
MONGO_URI=mongodb+srv://usuario:senha@cluster.mongodb.net/king
DNS_RESULT_ORDER=ipv4first
# Resolvedores DNS customizados opcionais, separados por vírgula (IPv4/IPv6 e porta opcional)
# DNS_SERVERS=1.1.1.1,8.8.8.8
# Ative apenas para diagnóstico temporário; o rastreamento de Promises adiciona custo em runtime
# ANTI_CRASH_TRACE_PROMISES=true

# ============================================
# INTEGRAÇÃO SPOTIFY (Opcional)
# ============================================
SPOTIFY_API_ENABLED=true
SPOTIFY_CLIENT_ID=SEU_SPOTIFY_CLIENT_ID
SPOTIFY_CLIENT_SECRET=SEU_SPOTIFY_CLIENT_SECRET

# ============================================
# DASHBOARD & OAUTH
# ============================================
DASHBOARD_CLIENT_ID=SEU_DISCORD_CLIENT_ID
DASHBOARD_CLIENT_SECRET=SEU_DISCORD_CLIENT_SECRET
# auto = IP atual desta maquina na rede; ou informe uma URL fixa, como https://bot.exemplo.com
# Cada endereco usado no login precisa estar em OAuth2 > Redirects no portal do Discord
DASHBOARD_DOMAIN=auto
DASHBOARD_CALLBACK=auto
DASHBOARD_SESSION_SECRET=SUBSTITUA_PELA_CHAVE_GERADA
# Gere com: openssl rand -hex 48
# Descomente somente se estiver atrás de um proxy reverso confiável
# DASHBOARD_TRUST_PROXY=1

# ============================================
# FONTES DE MÚSICA (Opcional)
# ============================================
VAGALUME_API_KEY=SUA_CHAVE_VAGALUME_AQUI

# ============================================
# TOP.GG (Opcional)
# ============================================
# Segredo do webhook de votos: whs_... (v1) ou o segredo definido por você no Top.gg (v0)
TOPGG_WEBHOOK_AUTH=SEU_SEGREDO_DO_WEBHOOK
# Token da API v1 do Top.gg, usado para atualizar servidores e comandos na página do bot
TOPGG_TOKEN=SEU_TOKEN_DO_TOPGG

# ============================================
# AMBIENTE
# ============================================
NODE_ENV=production
PORT=5000
```

Em produção, o dashboard exige um `DASHBOARD_SESSION_SECRET` aleatório com pelo menos 32 caracteres, credenciais OAuth válidas do Discord e uma URL HTTPS de callback; configurações ausentes, fracas ou de exemplo interrompem a inicialização do dashboard. Em desenvolvimento, se a chave de sessão for omitida, uma chave temporária será gerada e as sessões serão invalidadas após reiniciar o processo. Se o HTTPS terminar em um proxy reverso confiável, defina `DASHBOARD_TRUST_PROXY=1` somente quando esse proxy for confiável. O login regenera a sessão e o logout a destrói e remove o cookie.

As sessões ficam no MongoDB (coleção `dashboard_sessions`, pelo `connect-mongo`), então sobrevivem a reinicializações e podem ser compartilhadas por mais de uma instância do dashboard. As expiradas são removidas automaticamente.

As requisicoes do dashboard usam tokens CSRF vinculados a sessao nos metodos que alteram estado, alem de validar a origem quando o navegador envia os cabecalhos `Origin` ou Fetch Metadata. O webhook do Top.gg mantem a autenticacao do provedor e nao usa a verificacao CSRF de navegador. Os limites ficam em memoria por processo: 20 acessos de login/callback por 15 minutos, 30 controles de fila e 30 acoes de ticket por minuto, 60 outras alteracoes por minuto e 120 requisicoes de webhook Top.gg por minuto. Corpos JSON e URL-encoded tem limite de 256 KB; formularios aceitam ate 200 parametros. Requisicoes grandes retornam 413, origem/token CSRF invalido retorna 403 e limites excedidos retornam 429. A CSP do Helmet permite os scripts e manipuladores inline existentes, Bootstrap, Font Awesome e Google Fonts, alem do player oficial do YouTube usado no web player; remover as permissoes inline exige migrar os manipuladores existentes primeiro.

### Arquivos de Configuração

#### `botconfig/config.json`
Armazena configurações não sensíveis do bot:
```json
{
  "prefix": "k",
  "version": "7.0.0",
  "devIds": [],
  "loadSlashsGlobal": false,
  "music": { "relatedCount": 3 },
  "colors": { "yes": "#00BFFF", "no": "#FF0000" }
}
```

#### `botconfig/settings.json`
Tempo de espera padrão dos comandos, mensagens de permissão e de erro, e quanto tempo cada aviso fica visível.

Uma exceção não capturada é registrada com os valores sensíveis ocultos e encerra o processo com código 1, então rode o bot em um gerenciador de processos ou com política de reinício do container. Uma rejeição de Promise não tratada é apenas registrada, para que uma falha temporária do Lavalink não derrube o bot. O rastreamento da origem de Promises fica desativado normalmente; ative `ANTI_CRASH_TRACE_PROMISES=true` apenas durante um diagnóstico, pois adiciona custo em execução.

### Configuração do Discord Developer Portal

1. Acesse o [Discord Developer Portal](https://discord.com/developers/applications)
2. Crie uma Nova Aplicação
3. Vá para **OAuth2 > Redirects**
4. Adicione sua URL de callback:
   - Local: `http://localhost:5000/callback`
   - Produção: `https://seudominio.com/callback`
5. Copie **Client ID** e **Client Secret** para `.env`


##  Como Usar

### Iniciando o Bot

```bash
# Produção
npm start

# Desenvolvimento (com auto-reload)
npm run dev
```

O bot irá:
1. Conectar ao Discord
2. Carregar todos os comandos e eventos
3. Conectar ao Lavalink para música
4. Iniciar o dashboard web em `http://localhost:5000`

### Usando o Dashboard

1. Abra `http://localhost:5000` no seu navegador
2. Clique em "Login com Discord"
3. Autorize a aplicação
4. Acesse as configurações do seu servidor
5. Configure moderação, música e funcionalidades do bot

##  Comandos

Os comandos funcionam com `/` ou com o prefixo, que é `k` por padrão (por exemplo, `kplay`). A lista completa, com descrições, está na [página de comandos](https://kingbot.shardweb.app/commands).

### Atalhos
Os mais usados também funcionam sem o grupo: `/play`, `/skip`, `/stop`, `/fila`, `/adivinhe`, `/daily`, `/missoes`, `/perfil`, `/ranking`, `/loja`, `/votar`, `/help`.

### Todos os Comandos

| Categoria | Grupo com / | Comandos |
|---|---|---|
| **Música** | `/music` | `play`, `playtop`, `playskip`, `mix`, `skip`, `stop`, `nowplaying`, `seek`, `forward`, `rewind`, `replay`, `grab`, `lyrics`, `autoplay`, `addrelated`, `addend`, `247` |
| **Fila** | `/queue` | `list`, `status`, `jump`, `previous`, `move`, `remove`, `clear`, `loop`, `shuffle`, `volume` |
| **Playlists** | `/playlist` | `criar`, `adicionar`, `tocar`, `listar`, `remover` |
| **Filtros** | `/filter` | `filters`, `addfilter`, `setfilter`, `removefilter`, `listfilters`, `custombassboost`, `clear` |
| **Moderação** | `/moderacao` | `ban`, `unban`, `kick`, `mute`, `unmute`, `warn`, `unwarn`, `warnings`, `clearwarnings`, `caso`, `casos`, `apelar`, `lock`, `unlock`, `slowmode`, `purge` |
| **Tickets** | `/ticket` | `painelticket`, `ticketsettings`, `ticketadd`, `ticketremove`, `close` |
| **Economia** | `/economia` | `daily`, `balance`, `perfil`, `missoes`, `conquistas`, `ranking`, `loja`, `comprar`, `inventario`, `equipar`, `presentear`, `pay` |
| **Cassino** | `/cassino` | `cassino`, `blackjack`, `minas`, `roleta`, `slots` |
| **Jogos** | `/jogos` | `adivinhe`, `jogodavelha`, `ppt`, `caraoucoroa` |
| **Diversão** | `/diversao` | `8ball`, `ship` |
| **Utilidade** | `/utilidade` | `avatar`, `emoji`, `moeda`, `impostometro`, `confissão`, `votar`, `votos` |
| **Configurações** | `/configuracoes` | `prefix`, `dj`, `botchat`, `defaultvolume`, `defaultfilter`, `defaultautoplay` |
| **Informações** | `/info` | `help`, `botinfo`, `ping`, `uptime`, `invite`, `source`, `commandcount` |

##  Dashboard

### Autenticação
- Login seguro com Discord OAuth2
- Sessões persistentes com express-session e MongoDB
- Controle de acesso baseado em papéis

### Páginas

| Página | O que faz |
|---|---|
| `/` | Página inicial com respostas reais do bot |
| `/player` | Web player, neste aparelho ou no canal de voz |
| `/quiz` | Música do dia, treino e ranking |
| `/perfil` | Perfil, loja global, presentes e ranking |
| `/dashboard` | Seus servidores: configurações, AutoMod, tickets, loja do servidor e auditoria |
| `/queue/:guildID` | Fila de música ao vivo de um servidor |
| `/commands` e `/docs` | Lista de comandos e guias |
| `/status` | Status público com 90 dias de histórico |

Politica de acesso a tickets: o dono pode fechar ou reabrir o proprio ticket; membros com cargo de suporte em `ticketRoles` ou permissao `Manage Guild`/Administrador podem fechar e reabrir qualquer ticket. Somente suporte e administradores podem excluir tickets fechados. As interacoes do Discord e as APIs do dashboard aplicam a mesma politica.

##  Segurança

### Melhores Práticas

1. **Nunca comitar arquivo `.env`** - Contém credenciais sensíveis
2. **Rotacionar tokens regularmente** - Se exposto, regenerar imediatamente
3. **Usar segredos fortes** - Para `DASHBOARD_SESSION_SECRET`
4. **Autenticação MongoDB** - Usar senhas fortes e whitelist de IP
5. **HTTPS em produção** - Sempre usar SSL/TLS
6. **Helmet ativado** - Middleware de headers de segurança
7. **Validação de entrada** - Todas as entradas de usuário sanitizadas
8. **Sistema RBAC** - Gerenciamento granular de permissões

### Segurança de Ambiente
- Todos os segredos em `.env` (nunca no código)
- Credenciais diferentes por ambiente
- Validação de URL de webhook
- Sistema de bypass baseado em papéis para AutoMod

##  Resolução de Problemas

### Bot não inicia
```bash
# Verificar versão do Node
node --version  # Deve ser >= 22.12.0

# Limpar cache e reinstalar
rm -rf node_modules package-lock.json
npm install

# Verificar variáveis de ambiente
cat .env
```

### Erros de conexão com banco de dados
```bash
# Verificar URI do MongoDB
# Verificar: whitelist de IP no MongoDB Atlas
# Verificar: conectividade de rede
# Tentar: DNS_RESULT_ORDER=ipv4first no .env
```

### Música não toca
```bash
# Verificar se servidor Lavalink está rodando
# Verificar: bot tem permissões de voz
# Verificar: usuário está em canal de voz
# Logs: Verificar console por erros de Lavalink
```

### Dashboard não carrega
```bash
# Verificar: servidor dashboard rodando na PORTA 5000
# Verificar: credenciais OAuth corretas
# Verificar: URL de callback corresponde às configurações do Discord
# Logs: Verificar console por erros de Express
```

##  Documentação

- [Documentação Discord.js](https://discord.js.org)
- [Documentação Lavalink](https://lavalink.dev)
- [Guia Express.js](https://expressjs.com)
- [Documentação MongoDB](https://docs.mongodb.com)

##  Contribuindo

Contribuições são bem-vindas! Siga estes passos:

1. Faça Fork do repositório
2. Crie um branch para sua feature (`git checkout -b feature/minha-feature`)
3. Faça commit de suas mudanças (`git commit -m 'Adicionar minha feature'`)
4. Faça Push para o branch (`git push origin feature/minha-feature`)
5. Abra um Pull Request

##  Licença

Este projeto é licenciado sob a Licença MIT - veja o arquivo [LICENSE](LICENSE) para detalhes.

##  Suporte

- **Issues** - Abra uma [issue](https://github.com/Programador-jr/King/issues) no GitHub
- **Discussões** - Participe de nossas [GitHub Discussions](https://github.com/Programador-jr/King/discussions)
- **Discord** - Verifique nosso [canal de suporte](https://discord.gg/NypBbRgBJ3)

##  Mostre seu Apoio

Dê uma  neste projeto se o ajudou! Significa muito.
