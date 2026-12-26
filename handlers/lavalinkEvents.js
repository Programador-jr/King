const shortError = (error) => {
  if (!error) return "";
  let message = "";
  if (error instanceof Error) {
    message = error.message || error.name || "Error";
  } else if (typeof error === "object") {
    message = error.message || error.reason || error.code || "";
    if (!message) {
      try {
        const seen = new WeakSet();
        message = JSON.stringify(error, (key, value) => {
          if (/token|password|authorization|secret|sessionid/i.test(key)) return "[redacted]";
          if (value && typeof value === "object") {
            if (seen.has(value)) return "[circular]";
            seen.add(value);
          }
          return value;
        });
      } catch {
        message = Object.prototype.toString.call(error);
      }
    }
  } else {
    message = String(error);
  }
  return String(message || "").replace(/\s+/g, " ").trim().slice(0, 200);
};

const logShort = (level, message, error) => {
  const suffix = error ? ` ${shortError(error)}` : "";
  const line = `[Lavalink] ${message}${suffix}`.trim();
  if (level === "error") return console.error(line);
  if (level === "warn") return console.warn(line);
  return console.log(line);
};

logShort("info", "Handler iniciado.");
const Discord = require(`discord.js`);
const ee = require(`../botconfig/embed.json`);
const {
  MessageEmbed,
  AttachmentBuilder
} = require(`discord.js`);
const {
  check_if_dj
} = require("./functions");
const { clearVotes, requestSkip } = require("./skipVote");
const { isStay247 } = require("./stay247");
const { getSongSearchData, getLyricsWithFallback } = require("./lyricsService");
const { addSongPlayed } = require("../databases/mongodb");
const { getDashboardBaseUrl, getDashboardPort } = require("./dashboardConfig");
const { MENU_ID, VOLUME_STEP, createFinishedMessage, createPlayerMessage } = require("./playerMessage");
const { createSongDisc } = require("./songDisc");

const REFRESH_MS = 10000;
/** Pequenas correções do relógio do Lavalink não valem uma edição da mensagem. */
const CLOCK_TOLERANCE_S = 3;
const MAX_VOLUME = 150;
/** Mensagem da música atual de cada servidor. */
const panels = new Map();

const MAX_EMBED_LYRICS = 3900;
// Calculado a cada uso: com o dominio em "auto", o IP pode mudar com o bot ligado.
const currentDashboardUrl = () => getDashboardBaseUrl() || `http://127.0.0.1:${getDashboardPort()}`;

const safeSlug = (value) =>
  String(value || "lyrics")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "lyrics";

const replyAndDelete = async (interaction, payload) => {
  try {
    const options = { ...payload };
    if (!options.flags) {
      options.flags = 64;
    }
    delete options.ephemeral;
    delete options.fetchReply;
    
    if (interaction.replied || interaction.deferred) {
      const msg = await interaction.followUp(options);
      setTimeout(() => {
        msg?.delete?.().catch(() => {});
      }, 4000);
    } else {
      const msg = await interaction.reply(options);
      setTimeout(() => {
        msg?.delete?.().catch(() => {});
      }, 4000);
    }
  } catch (e) {
    // ignore
  }
};

const resolveSendableChannel = (target) => {
  if (!target) return null;
  if (typeof target.send === "function") return target;
  if (target.textChannel && typeof target.textChannel.send === "function") return target.textChannel;
  if (target.channel && typeof target.channel.send === "function") return target.channel;
  if (target.message?.channel && typeof target.message.channel.send === "function") return target.message.channel;
  return null;
};

const sendToChannel = async (target, payload, deleteAfterMs = 0) => {
  const channel = resolveSendableChannel(target);
  if (!channel) return null;
  try {
    const sent = await channel.send(payload);
    if (deleteAfterMs > 0 && sent?.delete) {
      setTimeout(() => sent.delete().catch(() => {}), deleteAfterMs);
    }
    return sent;
  } catch (e) {
    logShort("warn", "Falha ao enviar mensagem.", e);
    return null;
  }
};

module.exports = (client) => {
  const songId = (song) => song?.id || song?.url || song?.name;

  const buildPanel = (panel, queue) => {
    const endAt = Math.round(Date.now() / 1000 + (queue.songs[0].duration || 0) - (queue.currentTime || 0));
    if (!panel.endAt || Math.abs(panel.endAt - endAt) > CLOCK_TOLERANCE_S) panel.endAt = endAt;
    const payload = createPlayerMessage({ queue, endAt: panel.endAt, disc: panel.disc, dashboardUrl: currentDashboardUrl() });
    return { payload, signature: JSON.stringify(payload.components.map((component) => component.toJSON())) };
  };

  /** Só edita quando algo mudou. force devolve o menu ao estado inicial depois de uma escolha. */
  const refreshPanel = async (guildId, force = false) => {
    const panel = panels.get(guildId);
    const queue = client.lavalink.getQueue(guildId);
    if (!panel || !queue?.songs?.length || songId(queue.songs[0]) !== songId(panel.song)) return;
    const { payload, signature } = buildPanel(panel, queue);
    if (!force && signature === panel.signature) return;
    panel.signature = signature;
    await panel.message.edit(payload).catch((error) => logShort("warn", "Falha ao atualizar a mensagem da musica.", error));
  };

  const closePanel = async (guildId) => {
    const panel = panels.get(guildId);
    if (!panel) return;
    panels.delete(guildId);
    clearInterval(panel.timer);
    panel.collector.stop();
    await panel.message.edit(createFinishedMessage(panel.song)).catch(() => {});
  };

  client.lavalink.on('playSong', async (player, track) => {
    try {
      const guild = client.guilds.cache.get(player.guildId);
      if (!guild) return;
      void addSongPlayed(player.guildId, track);
      
      const queue = client.lavalink.getQueue(player.guildId);
      if (!queue || !queue.songs.length) return;
      
      const currentTrack = queue.songs[0];
      
      try {
        guild.me.voice.setDeaf(true).catch((e) => {});
      } catch (e) {}
      
      try {
        const textChannel = client.channels.cache.get(player.textChannelId);
        if (!textChannel) return;
        
        await closePanel(player.guildId);
        const canAttach = textChannel.permissionsFor?.(guild.members.me)?.has("AttachFiles") ?? false;
        const disc = canAttach ? await createSongDisc(currentTrack.thumbnail).catch(() => null) : null;
        // A capa pode demorar: se a música já mudou, a próxima mensagem é a que vale.
        const freshQueue = client.lavalink.getQueue(player.guildId);
        if (songId(freshQueue?.songs?.[0]) !== songId(currentTrack)) return;

        const panel = { song: currentTrack, disc };
        const { payload, signature } = buildPanel(panel, freshQueue);
        panel.signature = signature;
        panel.message = await textChannel.send(payload);
        const collector = panel.message.createMessageComponentCollector({
          filter: (i) => (i.isButton() || i.isStringSelectMenu()) && i.message.author.id == client.user.id
        });
        panel.collector = collector;
        panel.timer = setInterval(() => refreshPanel(player.guildId), REFRESH_MS);
        await closePanel(player.guildId);
        panels.set(player.guildId, panel);

        collector.on('collect', async i => {
         try {
          const action = i.customId === MENU_ID ? i.values[0] : i.customId;
          const liveQueue = client.lavalink.getQueue(i.guildId);
          if (!liveQueue || !Array.isArray(liveQueue.songs) || liveQueue.songs.length === 0) {
            return replyAndDelete(i, {
              content: `${client.allEmojis.x} **Nao ha nada tocando agora.**`,
              flags: 64
            });
          }
          const newQueue = liveQueue;
          let skipVote = null;
          if (action == `1` && i.member?.voice?.channel) {
            skipVote = requestSkip({ client, member: i.member, queue: newQueue });
            if (skipVote.status === "other-channel") {
              return replyAndDelete(i, { content: `${client.allEmojis.x} **Entre no meu canal de voz para votar.**`, flags: 64 });
            }
            if (skipVote.status === "voted" || skipVote.status === "repeated") {
              if (skipVote.status === "voted") {
                await sendToChannel(i.channel, { embeds: [new MessageEmbed()
                  .setColor(ee.color)
                  .setTitle(`**Votação para pular: ${skipVote.votes}/${skipVote.needed}**`)
                  .setDescription("Quem estiver ouvindo pode votar no botão de pular ou com o comando skip.")
                  .setFooter(`Voto de: ${i.member.user.tag}`, i.member.user.displayAvatarURL({ dynamic: true }))] }, 20000);
              }
              return replyAndDelete(i, { content: `**${skipVote.status === "repeated" ? "Você já votou" : "Voto registrado"}: ${skipVote.votes}/${skipVote.needed}**`, flags: 64 });
            }
          }
          if(action != `1` && action != `10` && check_if_dj(client, i.member, newQueue.songs[0])) {
            return replyAndDelete(i, {embeds: [new MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} **Voce nao e um DJ ou nao e o solicitador da musica!**`)
              .setDescription(`**CARGO-DJ:**\n${check_if_dj(client, i.member, newQueue.songs[0])}`)
            ],
            flags: 64});
          }
          if (action == `1`) {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor, junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            if (!skipVote || skipVote.status === "no-next") {
              return replyAndDelete(i, { content: `${client.allEmojis.x} **Nao ha proxima musica na fila.**`, flags: 64 });
            }
            
            await client.lavalink.skip(i.guild.id);
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(skipVote.status === "passed" ? `<:next:893930822267195453> **Votação aprovada (${skipVote.votes}/${skipVote.needed}). Pulei para a próxima música!**` : `<:next:893930822267195453> **Pulei para a proxima musica!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action == `2`) {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:stop:893931070410604594> **Parou de tocar e saiu do canal!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
            await client.lavalink.stop(i.guild.id);
          }

          if (action == `3`) {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            const queue = client.lavalink.getQueue(i.guildId);
            if (queue.paused) {
              await client.lavalink.resume(i.guild.id);
              replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:play:893931043571249174> **Despausado!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
            } else {
              await client.lavalink.pause(i.guild.id);
              replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:pause:893930949149097985> **Pausado!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
            }
          }

          if (action === "autoplay") {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            const queue = client.lavalink.getQueue(i.guildId);
            // Ligar já procura as próximas músicas, o que pode passar dos 3 segundos do Discord.
            await i.deferReply({ flags: 64 });
            await queue.toggleAutoplay();
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`${queue.autoplay ? `${client.allEmojis.check_mark} **Fila infinita ligada**`: `${client.allEmojis.x} **Fila infinita desligada**`}`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action == `5`) {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            await client.lavalink.shuffle(i.guild.id);
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:shuffle:893942706269749278> **Aleatorio!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action == `7`) {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            const queue = client.lavalink.getQueue(i.guildId);
            const newMode = queue.repeatMode === 2 ? 0 : 2;
            await client.lavalink.setRepeatMode(i.guild.id, newMode);
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`${newMode === 2 ? `${client.allEmojis.check_mark} **Loop ativado**`: `${client.allEmojis.x} **Loop desativado**`}`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action === "forward") {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            const queue = client.lavalink.getQueue(i.guildId);
            const newPosition = (queue.currentTime || 0) + 10;
            await client.lavalink.seek(i.guild.id, newPosition);
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:avancar:893930980312760390> **Avancou a musica por 10 Segundos!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action === "rewind") {
            let { member } = i;
            const { channel } = member.voice;
            if (!channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            
            const queue = client.lavalink.getQueue(i.guildId);
            const newPosition = Math.max(0, (queue.currentTime || 0) - 10);
            await client.lavalink.seek(i.guild.id, newPosition);
            replyAndDelete(i, { embeds: [new MessageEmbed().setColor(ee.color).setTimestamp().setTitle(`<:voltar:893930880307961886> **Retrocedeu a musica por 10 Segundos!**`).setFooter(`Acao por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))] });
          }

          if (action === "previous" || action.startsWith("volume-") || action.startsWith("filter:")) {
            const { member } = i;
            if (!member.voice.channel) return replyAndDelete(i, { content: `${client.allEmojis.x} **Por favor junte-se a um canal de voz primeiro!**`, flags: 64 });
            const queue = client.lavalink.getQueue(i.guildId);
            let result;
            if (action === "previous") {
              if (!queue.previousSongs?.length) return replyAndDelete(i, { content: `${client.allEmojis.x} **Não há música anterior.**`, flags: 64 });
              // Os filtros e a troca de música podem passar dos 3 segundos que o Discord espera.
              await i.deferReply({ flags: 64 });
              await queue.previous();
              result = "Voltando para a música anterior.";
            } else if (action.startsWith("volume-")) {
              const volume = Math.min(MAX_VOLUME, Math.max(0, queue.volume + (action === "volume-up" ? VOLUME_STEP : -VOLUME_STEP)));
              await queue.setVolume(volume);
              result = `Volume em ${volume}%.`;
            } else {
              const filter = action.slice("filter:".length);
              await i.deferReply({ flags: 64 });
              await queue.filters.set(filter === "none" ? [] : [filter]);
              result = filter === "none" ? "Filtros desligados." : `Filtro ${filter} ligado.`;
            }
            await replyAndDelete(i, { content: `**${result}**`, flags: 64 });
          }

          if (action !== "2" && action !== "10") await refreshPanel(i.guildId, i.customId === MENU_ID);

          if (action == `10`) {
            let { member } = i;
            try {
                if (!i.deferred && !i.replied) {
                    await i.deferReply({ flags: 64 }).catch(() => {});
                }
                const currentSong = newQueue?.songs?.[0];
                if (!currentSong) {
                    return i.editReply({ content: `${client.allEmojis.x} **Nao achei uma música ativa para buscar letra.**`, embeds: [] }).catch(() => {});
                }

                const query = {
                    title: currentSong.name,
                    artist: currentSong.artist || ""
                };
                const result = await getLyricsWithFallback(query, { vagalumeApiKey: process.env.VAGALUME_API_KEY || process.env.VAGALUME_KEY || "" });

                if (!result.lyrics) {
                    return i.editReply({ content: `${client.allEmojis.x} **Nao encontrei letra para essa música.**`, embeds: [] }).catch(() => {});
                }

                const sourceLabel = `${result.source}${result.synced ? " (sincronizada)" : ""}`;
                const fullLyrics = [`Fonte: ${sourceLabel}`, `Artista: ${result.artist || query.artist || "desconhecido"}`, `Música: ${result.title || query.title || currentSong.name}`, "", result.lyrics].join("\n");

                const embed = new MessageEmbed()
                    .setColor(ee.color)
                    .setTitle(`Letra - ${result.title || query.title || currentSong.name}`)
                    .setURL(currentSong.url)
                    .setThumbnail(currentSong.thumbnail || ee.footericon)
                    .setFooter(`Musica solicitada por: ${currentSong.user?.tag || member.user.tag}`);

                if (fullLyrics.length <= MAX_EMBED_LYRICS) {
                    embed.setDescription(fullLyrics);
                    return i.editReply({ content: null, embeds: [embed], files: [] }).catch(() => {});
                }

                embed.setDescription(`${[`Fonte: ${sourceLabel}`, `Artista: ${result.artist || query.artist || "desconhecido"}`, `Música: ${result.title || query.title || currentSong.name}`, ""].join("\n")}A letra completa excede o limite de um embed e foi enviada no arquivo abaixo.`);
                const filename = `lyrics-${safeSlug(`${result.artist || query.artist}-${result.title || query.title || currentSong.name}`)}.txt`;
                const file = new AttachmentBuilder(Buffer.from(fullLyrics, "utf8"), { name: filename });
                return i.editReply({ content: null, embeds: [embed], files: [file] }).catch(() => {});
            } catch (e) {
                logShort("warn", "Falha ao buscar letra.", e);
                const payload = { content: `${client.allEmojis.x} **Falha ao buscar a letra agora.**`, embeds: [] };
                if (i.deferred || i.replied) return i.editReply(payload).catch(() => {});
                return replyAndDelete(i, { ...payload, flags: 64 });
            }
          }
         } catch (error) {
          logShort("warn", "Falha ao usar o controle da musica.", error);
          await replyAndDelete(i, { content: `${client.allEmojis.x} **Não consegui fazer isso agora. Tente de novo.**`, flags: 64 });
         }
        });
      } catch (error) {
        logShort("warn", "Falha ao enviar mensagem da musica.", error);
      }
    } catch (error) {
      logShort("warn", "Falha ao tocar musica.", error);
    }
  });

  client.lavalink.on('finishSong', async (player, track) => {
    const panel = panels.get(player.guildId);
    // A próxima música pode começar antes deste aviso: não fecha a mensagem dela.
    if (panel && songId(panel.song) === (track?.info?.identifier || track?.info?.uri || track?.info?.title)) await closePanel(player.guildId);
  });

  client.lavalink.on('finish', async (player) => {
    try {
        clearVotes(player.guildId);
        const stay = isStay247(client, player.guildId);
        await sendToChannel(client.channels.cache.get(player.textChannelId), {
            embeds: [
                new MessageEmbed()
                    .setColor(stay ? ee.color : ee.wrongcolor)
                    .setFooter(ee.footertext, ee.footericon)
                    .setTitle(stay ? "FILA ENCERRADA" : "SAINDO DO CANAL")
                    .setDescription(`<:queue:893912259535966238> **Nao ha mais musicas restantes**${stay ? "\nContinuo no canal porque o modo 24/7 está ativo." : ""}`)
                    .setTimestamp()
            ] 
        });
        if (stay) return;
        
        await client.lavalink.stop(player.guildId);
    } catch (e) {
        logShort("warn", "Falha ao encerrar fila.", e);
    }
  });

  client.lavalink.on('queueRefilled', (guildId) => refreshPanel(guildId));

  client.lavalink.on('empty', async (player) => {
    if (player?.guildId) await closePanel(player.guildId);
    try {
        const guild = client.guilds.cache.get(player?.guildId);
        const voiceChannelId = player?.voiceChannelId || player?.voice?.channelId;
        const voiceChannel = voiceChannelId ? guild?.channels.cache.get(voiceChannelId) : null;

        // playerDestroy também acontece ao encerrar uma fila ou executar stop().
        // Só mostre "canal vazio" quando for possível confirmar que não há humanos.
        if (!voiceChannel?.members) return;
        const hasHumanMembers = voiceChannel.members.some((member) => !member.user?.bot);
        if (hasHumanMembers) return;

        const textChannel = client.channels.cache.get(player?.textChannelId);
        if (textChannel) {
            await textChannel.send({
                embeds: [
                    new MessageEmbed()
                        .setColor(ee.wrongcolor)
                        .setFooter(ee.footertext, ee.footericon)
                        .setTitle("CANAL VAZIO")
                        .setDescription("<:queue:893912259535966238> **O canal de voz ficou vazio, saindo do canal...**")
                        .setTimestamp()
                ]
            }).catch((error) => logShort("warn", "Falha ao enviar aviso de canal vazio.", error));
        }
    } catch (e) {
        logShort("warn", "Falha ao tratar canal vazio.", e);
    }
  });

  client.lavalink.on('nodeError', async (node, error) => {
    logShort("error", "Node error.", error);
  });

  client.lavalink.on('error', async (guildId, error) => {
    logShort("error", "Falha ao reproduzir faixa no Lavalink.", error);
    try {
      const player = client.lavalink.getPlayer(guildId);
      const textChannel = player?.textChannelId
        ? client.channels.cache.get(player.textChannelId)
        : null;
      if (!textChannel) return;
      await textChannel.send({
        embeds: [
          new MessageEmbed()
            .setColor(ee.wrongcolor)
            .setTitle("Falha ao reproduzir a música")
            .setDescription("O Lavalink não conseguiu reproduzir esta faixa. A fila foi preservada para evitar que várias músicas sejam puladas automaticamente. Verifique os logs do Lavalink e tente pular a faixa manualmente.")
            .setTimestamp()
        ]
      });
    } catch (sendError) {
      logShort("warn", "Falha ao notificar o canal sobre o erro de reprodução.", sendError);
    }
  });
};
