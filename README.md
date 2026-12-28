#  King Bot

**English** | [Português](README-pt.md)

A free Discord bot with music, a web player, a music quiz, moderation, tickets, an economy with shops and casino games, all managed from a web dashboard.

**Website:** https://kingbot.shardweb.app

![Discord.js](https://img.shields.io/badge/discord.js-v14.29.0-blue?style=flat-square&logo=discord)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-green?style=flat-square&logo=node.js)
![License](https://img.shields.io/badge/license-MIT-yellow?style=flat-square)
![Version](https://img.shields.io/badge/version-7.0.0-orange?style=flat-square)

##  Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Installation](#-installation)
- [Configuration](#-configuration)
- [Usage](#-usage)
- [Commands](#-commands)
- [Dashboard](#-dashboard)
- [Security](#-security)
- [Contributing](#-contributing)
- [Support](#-support)

##  Features

###  **Music**
- **Playback through Lavalink**, with several nodes and automatic failover
- **YouTube, Spotify and SoundCloud** links, plus search by name
- **Player panel on Discord** with buttons and the album cover as a spinning disc
- **Endless queue** that keeps playing related songs when the queue ends
- **Saved playlists**, personal or shared with the server
- **24/7 mode**, or a visible countdown before the bot leaves the voice channel
- **Vote to skip** when more people are listening; whoever is alone with the bot has full control
- **Lyrics, filters, custom bass boost, seek, loop and shuffle**

###  **Web Player**
- **Deezer catalog**: charts, artists, albums, playlists and search with suggestions
- **On this device**: full songs in the browser through the official YouTube player, without joining a voice channel
- **On the voice channel**: controls what the bot is playing in the server, with the queue shared by everyone
- **Synced lyrics**, drag-and-drop queue, related songs and your saved playlists

###  **Music Games**
- **Song quiz on the website**: song of the day, practice mode and ranking
- **Guess the Song on Discord**: themes, hints and King Coins for whoever answers first

###  **Moderation**
- **Ban, kick, mute, warn, lock, slowmode and purge** commands
- **Numbered cases** with a history for each member, and appeals sent by the punished user
- **AutoMod**: spam, links, invites, banned words and new accounts, with progressive penalties

###  **Tickets**
- **Panels created in the dashboard**, with categories and support roles
- **Transcripts**, close/reopen flow and logs

###  **Economy**
- **King Coins** earned with daily rewards, missions, achievements, games and Top.gg votes
- **Global shop** with titles, badges and banners organized by rarity
- **Server shop** where each server sells its own roles
- **Profiles, rankings, gifts and transfers**, on Discord and on the website
- **Casino**: blackjack, mines, roulette and slots, with a daily limit

###  **Web Dashboard**
- **Discord OAuth2 login** with sessions stored in MongoDB
- **Server settings, AutoMod, tickets, shop and live music queue** in one place
- **Audit log** of the changes made in the dashboard
- **Public status page** with 90 days of history per component
- **Responsive interface** with stacked notifications and support for reduced motion

###  **Security**
- **CSRF protection, rate limits and security headers** on the dashboard
- **Role-based access** to server and ticket actions
- **Verified Top.gg webhooks**
- **Secrets only in environment variables**, redacted from error logs

##  Tech Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| **Runtime** | Node.js | >= 22.12.0 |
| **Discord Library** | discord.js | v14.29.0 |
| **Music System** | Lavalink Client | v2.11.3 |
| **Web Framework** | Express | v5.3.0 |
| **Template Engine** | EJS | v7.0.2 |
| **Database** | MongoDB + Mongoose | v9.13.7 |
| **Session Store** | express-session + connect-mongo | v1.19.0 / v6.0.0 |
| **Authentication** | Passport (Discord) | v0.7.0 |
| **Security** | Helmet | v9.0.0 |
| **Media Sources** | Lavalink, youtubei.js, Deezer API | youtubei.js v18.3.0 |

##  Installation

### Prerequisites
- Node.js >= 22.12.0
- npm or yarn
- MongoDB (local or Atlas)
- Discord Bot Token
- (Optional) Spotify API credentials
- (Optional) Lavalink server for music

### Clone & Install

```bash
# Clone the repository
git clone https://github.com/Programador-jr/King.git
cd King

# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Edit .env with your credentials
nano .env
```

## Local Lavalink integration

The Lavalink service is maintained separately in [King-Lavalink](https://github.com/Programador-jr/King-Lavalink). Follow that repository's README to install Java, prepare the server, and enable the official `youtube-source` plugin.

To connect a local copy of this bot to your local Lavalink instance, set these variables in the King's `.env`, using the same password stored in `King-Lavalink/application.yml`:

```env
LAVALINK_LOCAL=true
LAVALINK_HOST=127.0.0.1
LAVALINK_PORT=2333
LAVALINK_SECURE=false
LAVALINK_PASSWORD=YOUR_APPLICATION_YML_PASSWORD
```

With `LAVALINK_LOCAL=true`, the bot selects only the local node and ignores `botconfig/lavalink.json`. Remove the variable or set it to `false` to keep using the configured node list as before. Do not commit the password or use this local configuration on production hosting.

##  Configuration

### Environment Variables (`.env`)

```env
# ============================================
# DISCORD BOT
# ============================================
TOKEN=YOUR_BOT_TOKEN_HERE
PREFIX=k

# ============================================
# DATABASE
# ============================================
MONGO_URI=mongodb+srv://user:password@cluster.mongodb.net/king
DNS_RESULT_ORDER=ipv4first
# Optional custom DNS resolvers (comma-separated IPv4/IPv6 addresses, optionally with ports)
# DNS_SERVERS=1.1.1.1,8.8.8.8
# Set only for temporary diagnostics; promise stack tracking adds runtime overhead
# ANTI_CRASH_TRACE_PROMISES=true

# ============================================
# SPOTIFY INTEGRATION (Optional)
# ============================================
SPOTIFY_API_ENABLED=true
SPOTIFY_CLIENT_ID=YOUR_SPOTIFY_CLIENT_ID
SPOTIFY_CLIENT_SECRET=YOUR_SPOTIFY_CLIENT_SECRET

# ============================================
# DASHBOARD & OAUTH
# ============================================
DASHBOARD_CLIENT_ID=YOUR_DISCORD_CLIENT_ID
DASHBOARD_CLIENT_SECRET=YOUR_DISCORD_CLIENT_SECRET
# auto = this machine's current LAN IP; or set a fixed URL such as https://bot.example.com
# Every address used to log in must be listed under OAuth2 > Redirects in the Discord portal
DASHBOARD_DOMAIN=auto
DASHBOARD_CALLBACK=auto
DASHBOARD_SESSION_SECRET=REPLACE_WITH_GENERATED_SECRET
# Generate with: openssl rand -hex 48
# Uncomment only when running behind one trusted reverse proxy
# DASHBOARD_TRUST_PROXY=1

# ============================================
# MUSIC SOURCES (Optional)
# ============================================
VAGALUME_API_KEY=YOUR_VAGALUME_KEY_HERE

# ============================================
# TOP.GG (Optional)
# ============================================
# Vote webhook secret: whs_... (v1) or the secret you set on Top.gg (v0)
TOPGG_WEBHOOK_AUTH=YOUR_TOPGG_WEBHOOK_SECRET
# Top.gg API v1 token, used to update the server count and commands on the bot page
TOPGG_TOKEN=YOUR_TOPGG_TOKEN

# ============================================
# ENVIRONMENT
# ============================================
NODE_ENV=production
PORT=5000
```

In production, the dashboard requires a random `DASHBOARD_SESSION_SECRET` of at least 32 characters, valid Discord OAuth credentials, and an HTTPS callback URL; missing, weak, or placeholder settings stop dashboard startup. In development, an omitted session secret is generated temporarily, invalidating sessions after a restart. If HTTPS is terminated by a trusted reverse proxy, set `DASHBOARD_TRUST_PROXY=1` only when the proxy is trusted. Login regenerates the session, and logout destroys it and clears the cookie.

Sessions are stored in MongoDB (`dashboard_sessions` collection, through `connect-mongo`), so they survive restarts and can be shared by more than one dashboard instance. Expired sessions are removed automatically.

Dashboard requests use session-backed CSRF tokens on state-changing methods, plus same-origin checks when browsers send `Origin` or Fetch Metadata headers. The Top.gg webhook keeps its provider authentication flow and skips browser CSRF checks. The dashboard applies in-memory rate limits per process: 20 login/callback requests per 15 minutes, 30 queue controls and 30 ticket actions per minute, 60 other mutations per minute, and 120 Top.gg webhook requests per minute. JSON and URL-encoded bodies are limited to 256 KB; URL-encoded forms accept up to 200 parameters. Oversized requests return 413, cross-origin or invalid-CSRF requests return 403, and rate limits return 429. Helmet's CSP allows the existing inline dashboard scripts and event handlers together with the Bootstrap, Font Awesome, and Google Fonts assets, plus the official YouTube player used by the web player; removing inline-script allowances requires migrating those legacy handlers first.

### Configuration Files

#### `botconfig/config.json`
Stores non-sensitive bot settings:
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
Default command cooldown, permission and error messages, and how long each notice stays on screen.

An uncaught exception is logged with sensitive values redacted and ends the process with exit code 1, so run the bot under a process manager or container restart policy. An unhandled promise rejection is only logged, so a temporary Lavalink failure does not take the bot down. Promise creation stack tracking is disabled normally; enable `ANTI_CRASH_TRACE_PROMISES=true` only while diagnosing an issue because it adds runtime overhead.

### Discord Developer Portal Setup

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a New Application
3. Go to **OAuth2 > Redirects**
4. Add your callback URL:
   - Local: `http://localhost:5000/callback`
   - Production: `https://yourdomain.com/callback`
5. Copy **Client ID** and **Client Secret** to `.env`

##  Usage

### Starting the Bot

```bash
# Production
npm start

# Development (with auto-reload)
npm run dev
```

The bot will:
1. Connect to Discord
2. Load all commands and events
3. Connect to Lavalink for music
4. Start the web dashboard on `http://localhost:5000`

### Using the Dashboard

1. Open `http://localhost:5000` in your browser
2. Click "Login with Discord"
3. Authorize the application
4. Access your server's settings
5. Configure moderation, music, and bot features

##  Commands

Commands work as slash commands or with the prefix, which is `k` by default (for example, `kplay`). Command names and replies are in Portuguese. The full list, with descriptions, is on the [commands page](https://kingbot.shardweb.app/commands).

### Shortcuts
The most used commands also work without the group: `/play`, `/skip`, `/stop`, `/fila`, `/adivinhe`, `/daily`, `/missoes`, `/perfil`, `/ranking`, `/loja`, `/votar`, `/help`.

### All Commands

| Category | Slash group | Commands |
|---|---|---|
| **Music** | `/music` | `play`, `playtop`, `playskip`, `mix`, `skip`, `stop`, `nowplaying`, `seek`, `forward`, `rewind`, `replay`, `grab`, `lyrics`, `autoplay`, `addrelated`, `addend`, `247` |
| **Queue** | `/queue` | `list`, `status`, `jump`, `previous`, `move`, `remove`, `clear`, `loop`, `shuffle`, `volume` |
| **Playlists** | `/playlist` | `criar`, `adicionar`, `tocar`, `listar`, `remover` |
| **Filters** | `/filter` | `filters`, `addfilter`, `setfilter`, `removefilter`, `listfilters`, `custombassboost`, `clear` |
| **Moderation** | `/moderacao` | `ban`, `unban`, `kick`, `mute`, `unmute`, `warn`, `unwarn`, `warnings`, `clearwarnings`, `caso`, `casos`, `apelar`, `lock`, `unlock`, `slowmode`, `purge` |
| **Tickets** | `/ticket` | `painelticket`, `ticketsettings`, `ticketadd`, `ticketremove`, `close` |
| **Economy** | `/economia` | `daily`, `balance`, `perfil`, `missoes`, `conquistas`, `ranking`, `loja`, `comprar`, `inventario`, `equipar`, `presentear`, `pay` |
| **Casino** | `/cassino` | `cassino`, `blackjack`, `minas`, `roleta`, `slots` |
| **Games** | `/jogos` | `adivinhe`, `jogodavelha`, `ppt`, `caraoucoroa` |
| **Fun** | `/diversao` | `8ball`, `ship` |
| **Utility** | `/utilidade` | `avatar`, `emoji`, `moeda`, `impostometro`, `confissão`, `votar`, `votos` |
| **Settings** | `/configuracoes` | `prefix`, `dj`, `botchat`, `defaultvolume`, `defaultfilter`, `defaultautoplay` |
| **Info** | `/info` | `help`, `botinfo`, `ping`, `uptime`, `invite`, `source`, `commandcount` |

##  Dashboard

### Authentication
- Secure Discord OAuth2 login
- Persistent sessions with express-session and MongoDB
- Role-based access control

### Pages

| Page | What it does |
|---|---|
| `/` | Landing page with real answers from the bot |
| `/player` | Web player, on this device or on the voice channel |
| `/quiz` | Song of the day, practice mode and ranking |
| `/perfil` | Profile, global shop, gifts and ranking |
| `/dashboard` | Your servers: settings, AutoMod, tickets, server shop and audit log |
| `/queue/:guildID` | Live music queue of a server |
| `/commands` and `/docs` | Command list and guides |
| `/status` | Public status with 90 days of history |

Ticket access policy: ticket owners may close or reopen their own tickets; members with a configured `ticketRoles` support role or `Manage Guild`/Administrator permission may close and reopen any ticket. Only support staff and administrators may delete a closed ticket. Discord interactions and dashboard APIs enforce the same policy.

##  Security

### Best Practices

1. **Never commit `.env` file** - It contains sensitive credentials
2. **Rotate tokens regularly** - If exposed, regenerate immediately
3. **Use strong secrets** - For `DASHBOARD_SESSION_SECRET`
4. **MongoDB authentication** - Use strong passwords and IP whitelist
5. **HTTPS in production** - Always use SSL/TLS
6. **Helmet enabled** - Security headers middleware active
7. **Input validation** - All user inputs are sanitized
8. **RBAC system** - Granular permission management

### Environment Security
- All secrets in `.env` (never in code)
- Different credentials per environment
- Webhook URL validation
- Role-based bypass system for AutoMod

##  Troubleshooting

### Bot not starting
```bash
# Check Node version
node --version  # Should be >= 22.12.0

# Clear cache and reinstall
rm -rf node_modules package-lock.json
npm install

# Check environment variables
cat .env
```

### Database connection errors
```bash
# Verify MongoDB URI
# Check: IP whitelist in MongoDB Atlas
# Check: Network connectivity
# Try: DNS_RESULT_ORDER=ipv4first in .env
```

### Music not playing
```bash
# Verify Lavalink server is running
# Check: Bot has voice permissions
# Check: User is in voice channel
# Logs: Check console for Lavalink errors
```

### Dashboard not loading
```bash
# Check: Dashboard server is running on PORT 5000
# Check: OAuth credentials are correct
# Check: Callback URL matches Discord settings
# Logs: Check console for Express errors
```

##  Documentation

- [Discord.js Documentation](https://discord.js.org)
- [Lavalink Documentation](https://lavalink.dev)
- [Express.js Guide](https://expressjs.com)
- [MongoDB Documentation](https://docs.mongodb.com)

##  Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

##  License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

##  Support

- **Issues** - Open an [issue](https://github.com/Programador-jr/King/issues) on GitHub
- **Discussions** - Join our [GitHub Discussions](https://github.com/Programador-jr/King/discussions)
- **Discord** - Check our [support channel](https://discord.gg/NypBbRgBJ3)

##  Show Your Support

Give this project a  if it helped you! It means a lot.
