/** Ações de playlist usadas pelo comando de prefixo e pelos comandos de barra. */
const { MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const { PlaylistError, cleanName, createPlaylistStore } = require("./playlistStore");

const LIST_LIMIT = 20;
const store = createPlaylistStore();

/** Título de faixa dentro de um link: colchetes e quebras estragariam a formatação. */
const trackLine = (track, index) => {
  const title = String(track.title).replace(/[[\]`*]/g, "").replace(/\s+/g, " ").slice(0, 70);
  return `**${index + 1}.** ${track.uri ? `[${title}](${track.uri})` : title}`;
};

/** Canal de voz da pessoa, se o King puder tocar nele. */
function requireVoiceChannel(member) {
  const channel = member.voice?.channel;
  if (!channel) throw new PlaylistError("Entre em um canal de voz primeiro.");
  const me = member.guild.members.me;
  if (me?.voice?.channel && me.voice.channel.id !== channel.id) throw new PlaylistError("Já estou tocando em outro canal de voz.");
  const permissions = channel.permissionsFor(me);
  if (!permissions?.has(["Connect", "Speak"])) throw new PlaylistError("Não tenho permissão para entrar ou falar nesse canal.");
  if (channel.full && me?.voice?.channelId !== channel.id) throw new PlaylistError("Seu canal de voz está cheio.");
  return channel;
}

/** Playlists do servidor só mudam por DJ ou por quem gerencia o servidor. */
function canEditGuildPlaylists(client, member) {
  if (member.permissions.has("MANAGE_GUILD") || member.permissions.has("ADMINISTRATOR")) return true;
  const djRoles = client.settings.get(member.guild.id, "djroles") || [];
  return djRoles.some((roleId) => member.roles.cache.has(roleId));
}

function ownerFor(member, scope) {
  return scope === "servidor" ? { type: "guild", id: member.guild.id } : { type: "user", id: member.id };
}

function editableOwner(client, member, scope) {
  if (scope === "servidor" && !canEditGuildPlaylists(client, member)) {
    throw new PlaylistError("Só DJs ou quem gerencia o servidor podem mudar as playlists do servidor.");
  }
  return ownerFor(member, scope);
}

const actions = {
  async criar({ client, member, scope, name }) {
    const playlist = await store.create(editableOwner(client, member, scope), name, member.id);
    return { title: `Playlist "${playlist.name}" criada`, description: "Use `playlist adicionar` para colocar músicas nela." };
  },

  async adicionar({ client, member, scope, name, query }) {
    const owner = editableOwner(client, member, scope);
    // Confere a playlist antes de gastar uma busca no Lavalink.
    await store.get(owner, name);
    let tracks;
    if (query) {
      tracks = await client.lavalink.findTracks(query, member.user);
    } else {
      const current = client.lavalink.getPlayer(member.guild.id)?.queue?.current;
      if (!current) throw new PlaylistError("Informe uma música ou link, ou toque algo para eu adicionar a faixa atual.");
      tracks = [current];
    }
    const { playlist, added, ignored, total } = await store.addTracks(owner, name, tracks);
    const what = added.length === 1 ? trackLine(added[0], total - 1) : `${added.length} músicas adicionadas.`;
    return {
      title: `Playlist "${playlist.name}" atualizada`,
      description: `${what}\nTotal: ${total}${ignored ? `\n${ignored} ficaram de fora por causa do limite.` : ""}`,
    };
  },

  async tocar({ client, member, scope, name, textChannel }) {
    const owners = scope ? [ownerFor(member, scope)] : [ownerFor(member), ownerFor(member, "servidor")];
    const playlist = await store.findFirst(owners, name);
    if (!playlist.tracks.length) throw new PlaylistError(`A playlist "${playlist.name}" está vazia.`);

    const channel = requireVoiceChannel(member);
    const { startedPlayback } = await client.lavalink.playSavedTracks(channel, playlist.tracks, { member, textChannel });
    return {
      title: `${startedPlayback ? "Tocando" : "Na fila"}: playlist "${playlist.name}"`,
      description: `${playlist.tracks.length} música(s) adicionada(s) à fila.`,
    };
  },

  async listar({ member, scope, name }) {
    if (cleanName(name)) {
      const owners = scope ? [ownerFor(member, scope)] : [ownerFor(member), ownerFor(member, "servidor")];
      const playlist = await store.findFirst(owners, name);
      const lines = playlist.tracks.slice(0, LIST_LIMIT).map(trackLine);
      let hidden = playlist.tracks.length - lines.length;
      // A descrição do embed aceita até 4096 caracteres, e links longos podem passar disso.
      while (lines.join("\n").length > 3900) { lines.pop(); hidden += 1; }
      if (hidden) lines.push(`e mais ${hidden}.`);
      return { title: `Playlist "${playlist.name}" (${playlist.tracks.length})`, description: lines.join("\n") || "Ainda sem músicas." };
    }

    const format = (items) => items.map((item) => `**${item.name}** (${item.total})`).join("\n") || "Nenhuma ainda.";
    const sections = [];
    if (scope !== "servidor") sections.push(`__Suas playlists__\n${format(await store.list(ownerFor(member)))}`);
    if (scope !== "usuario") sections.push(`__Playlists do servidor__\n${format(await store.list(ownerFor(member, "servidor")))}`);
    return { title: "Playlists salvas", description: sections.join("\n\n") };
  },

  async remover({ client, member, scope, name, position }) {
    const owner = editableOwner(client, member, scope);
    if (position !== null && position !== undefined) {
      const { playlist, track } = await store.removeTrack(owner, name, position);
      return { title: `Música removida de "${playlist.name}"`, description: track.title };
    }
    const playlist = await store.remove(owner, name);
    return { title: `Playlist "${playlist.name}" removida`, description: `Ela tinha ${playlist.tracks.length} música(s).` };
  },
};

/** Executa a ação e sempre devolve um embed, também quando algo dá errado. */
async function runPlaylistAction(action, context) {
  const embed = new MessageEmbed().setFooter(ee.footertext, ee.footericon);
  try {
    const { title, description } = await actions[action](context);
    embed.setColor(ee.color).setTitle(title.slice(0, 256));
    if (description) embed.setDescription(description);
  } catch (error) {
    const expected = error instanceof PlaylistError;
    if (!expected) console.error(`[playlist] Falha em "${action}":`, error);
    embed.setColor(ee.wrongcolor).setTitle(expected ? error.message.slice(0, 256) : "Não consegui concluir. Tente de novo em instantes.");
    if (!expected && error?.message) embed.setDescription(`\`\`\`${String(error.message).slice(0, 500)}\`\`\``);
  }
  return embed;
}

const ACTIONS = Object.keys(actions);
module.exports = { ACTIONS, canEditGuildPlaylists, requireVoiceChannel, runPlaylistAction };
