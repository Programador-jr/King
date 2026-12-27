/** Adivinhe a música: o King toca um trecho e o primeiro a escrever o nome no chat ganha King Coins. */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } = require("discord.js");
const ee = require("../botconfig/embed.json");
const emojis = require("../botconfig/emojis.json");
const economy = require("../botconfig/economy.json");
const themes = require("../botconfig/guessSongs.json");
const { payGuess, recordGame } = require("./economyProgress");
const { cancelLeave, startLeave } = require("./leaveCountdown");
const { check_if_dj } = require("./functions");
const { getListenerIds } = require("./skipVote");
const { isPlayable } = require("./relatedSongs");

const GAME = "adivinhe";
const STOP_BUTTON = "king-guess:stop";
const ALL_THEMES = "todos";
const ROUND_CHOICES = [3, 5, 10];
const DEFAULT_ROUNDS = 5;
const TIMES = { hint: 15000, round: 35000, reveal: 7000 };
/** O trecho começa depois da introdução, onde a música costuma ser mais fácil de reconhecer. */
const START_AT = 0.3;
const START_TIMEOUT_MS = 12000;
/** Músicas recentes de cada servidor não voltam na partida seguinte. */
const MAX_RECENT = 40;
const MAX_GUESS_LENGTH = 100;
/** Se a busca estiver fora do ar, insistir na lista inteira só pioraria um bloqueio. */
const MAX_FAILURES = 4;

const { reward, hintReward, maxPaidPerDay } = economy.guess;
const recentSongs = new Map();

const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/&/g, " e ").replace(/['’`.]/g, "").replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

const parseSong = (entry) => {
  const [title, artist] = entry.split(" | ");
  return { title, artist };
};

function getSongs(theme) {
  const lists = themes[theme] ? [themes[theme]] : Object.values(themes);
  return lists.flatMap(({ songs }) => songs.map(parseSong));
}

function shuffle(items) {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [list[index], list[other]] = [list[other], list[index]];
  }
  return list;
}

/** Letras trocadas, a mais ou a menos entre dois textos. */
function editDistance(left, right) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length];
}

/** Aceita acento e pontuação diferentes, pequenos erros de digitação e o nome junto com o artista. */
function isCorrectGuess(guess, { title, artist }) {
  if (String(guess).length > MAX_GUESS_LENGTH) return false;
  const [typed, name, singer] = [normalize(guess), normalize(title), normalize(artist)];
  if (!typed) return false;
  const answers = [name, `${name} ${singer}`, `${singer} ${name}`];
  return answers.some((answer) => editDistance(typed, answer) <= Math.floor(answer.length / 7));
}

/** Primeira letra de cada palavra e o tamanho dela: "Tempo Perdido" vira "T____ P______". */
const maskTitle = (title) => title.replace(/[\p{L}\p{N}]+/gu, (word) => word[0] + "_".repeat(word.length - 1));

const pickSongs = (guildId, theme) => {
  const recent = new Set(recentSongs.get(guildId));
  const songs = shuffle(getSongs(theme));
  // As recentes ficam por último, para um tema curto nunca ficar sem música.
  return [...songs.filter(({ title }) => !recent.has(title)), ...songs.filter(({ title }) => recent.has(title))];
};
const remember = (guildId, title) => recentSongs.set(guildId, [...(recentSongs.get(guildId) || []).filter((item) => item !== title), title].slice(-MAX_RECENT));

const seconds = (ms) => Math.floor(ms / 1000);
const coins = (amount) => `**${amount}** ${emojis.King_Coin}`;

class GuessGame {
  constructor({ client, voiceChannel, textChannel, host, theme, rounds, times = TIMES }) {
    Object.assign(this, { client, voiceChannel, textChannel, host, theme, rounds, times });
    this.guildId = voiceChannel.guild.id;
    this.lavalink = client.lavalink;
    this.scores = new Map();
    this.stopped = null;
    this.finishRound = null;
  }

  stop(reason) {
    if (this.stopped) return;
    this.stopped = reason;
    this.finishRound?.(null);
  }

  embed(title, description) {
    return new EmbedBuilder().setColor(ee.color).setTitle(title).setDescription(description).setFooter({ text: ee.footertext, iconURL: ee.footericon });
  }

  send(title, description, { stoppable = false } = {}) {
    const components = stoppable
      ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(STOP_BUTTON).setLabel("Encerrar partida").setStyle(ButtonStyle.Secondary))]
      : [];
    return this.textChannel.send({ embeds: [this.embed(title, description)], components, allowedMentions: { parse: [] } });
  }

  /** Toca o trecho da próxima música que carregar. As que falharem são puladas sem gastar a rodada, até MAX_FAILURES seguidas. */
  async playNext(songs) {
    for (let failures = 0; failures < MAX_FAILURES && songs.length && !this.stopped; failures += 1) {
      const song = songs.shift();
      try {
        const found = await this.lavalink.searchTracks(this.player, { query: `${song.title} ${song.artist}`, source: "ytmsearch" }, this.client.user);
        const track = found.tracks.slice(0, 10).find((item) => isPlayable(item) && isCorrectTrack(item, song));
        if (!track) continue;
        const startedAfter = Date.now();
        await this.player.play({ clientTrack: track, position: Math.floor(track.info.duration * START_AT), paused: false });
        await this.lavalink.waitForTrackStart(this.guildId, START_TIMEOUT_MS, startedAfter);
        remember(this.guildId, song.title);
        return { ...song, url: track.info.uri };
      } catch (error) {
        console.warn("[Adivinhe] Música pulada:", song.title, error?.message || error);
        // Player encerrado durante a busca: não adianta tentar outra.
        if (this.lavalink.getPlayer(this.guildId) !== this.player) this.stop("left");
      }
    }
    return null;
  }

  /** Espera o primeiro acerto de quem está ouvindo, ou o fim do tempo. */
  waitForAnswer(song, onHint) {
    return new Promise((resolve) => {
      let hinted = false;
      const collector = this.textChannel.createMessageCollector({
        filter: (message) => !message.author.bot && isCorrectGuess(message.content, song),
      });
      const done = (result) => {
        clearTimeout(hintTimer);
        clearTimeout(endTimer);
        this.finishRound = null;
        collector.stop();
        resolve(result);
      };
      const hintTimer = setTimeout(() => { hinted = true; onHint(); }, this.times.hint);
      const endTimer = setTimeout(() => done(null), this.times.round);
      this.finishRound = done;
      collector.on("collect", (message) => {
        if (!getListenerIds(this.voiceChannel).includes(message.author.id)) {
          message.reply({ content: "Entre no canal de voz comigo para valer.", allowedMentions: { repliedUser: false } }).catch(() => {});
          return;
        }
        done({ message, amount: hinted ? hintReward : reward });
      });
    });
  }

  async playRound(number, songs) {
    const song = await this.playNext(songs);
    if (!song || this.stopped) return false;
    const endsAt = seconds(Date.now() + this.times.round);
    const heading = `Rodada ${number} de ${this.rounds}`;
    const prompt = `**Que música é essa?** Escreva o nome aqui no chat.\nO tempo acaba <t:${endsAt}:R>.`;
    const question = await this.send(heading, `${prompt}\nVale ${coins(reward)}.`, { stoppable: true });
    const answer = await this.waitForAnswer(song, () => {
      const hint = `Dica: \`${maskTitle(song.title)}\`, de ${escapeMarkdown(song.artist)}. Agora vale ${coins(hintReward)}.`;
      question.edit({ embeds: [this.embed(heading, `${prompt}\n${hint}`)] }).catch(() => {});
    });
    await question.edit({ components: [] }).catch(() => {});
    const name = `[${escapeMarkdown(song.title)}](${song.url}), de ${escapeMarkdown(song.artist)}`;
    if (answer) await this.payWinner(answer, name);
    else if (!this.stopped) await this.send("Ninguém acertou", `Era ${name}.`);
    if (!this.stopped) await this.pause(this.times.reveal);
    return true;
  }

  async payWinner({ message, amount }, name) {
    const { id } = message.author;
    this.scores.set(id, (this.scores.get(id) || 0) + 1);
    const paid = await payGuess(id, amount, maxPaidPerDay);
    const prize = paid ? `ganhou ${coins(paid)}` : "acertou, mas já ganhou o máximo de hoje";
    await this.send("Acertou", `<@${id}> ${prize}.\nEra ${name}.`);
  }

  /** O King continua tocando a música enquanto mostra a resposta. */
  pause(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.finishRound = () => { clearTimeout(timer); resolve(); };
    }).then(() => { this.finishRound = null; });
  }

  describeResult() {
    const ranking = [...this.scores].sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([id, points], index) => `${index + 1}. <@${id}>: ${points} ${points === 1 ? "acerto" : "acertos"}`);
    return ranking.length ? ranking.join("\n") : "Ninguém pontuou desta vez.";
  }

  async run() {
    let played = 0;
    try {
      this.player = await this.lavalink.ensureConnectedPlayer(this.voiceChannel, { textChannel: this.textChannel });
      if (!(await this.lavalink.waitForVoiceSession(this.guildId, START_TIMEOUT_MS))) throw new Error("sessão de voz não ficou pronta");
      await cancelLeave(this.guildId);
      const songs = pickSongs(this.guildId, this.theme);
      while (played < this.rounds && !this.stopped && await this.playRound(played + 1, songs)) played += 1;
    } catch (error) {
      console.error("[Adivinhe] A partida parou:", error?.message || error);
      this.stopped ||= "error";
    }
    await this.finish(played);
  }

  async finish(played) {
    this.lavalink.guessGames.delete(this.guildId);
    try {
      if (this.stopped !== "left" && this.lavalink.getPlayer(this.guildId) === this.player && this.player) {
        // Encerra só a música: o "finish" que vem depois começa a contagem para sair do canal.
        if (this.player.queue.current) await this.player.stopPlaying(true, false);
        else startLeave(this.client, this.guildId, "finished");
      }
      if (played) recordGame(this.host.id, GAME);
      if (!played && this.stopped !== "stopped") return await this.send("A partida não começou", "Não consegui tocar as músicas agora. Tente de novo em instantes.");
      return await this.send("Fim da partida", `${this.describeResult()}\n\nPara jogar de novo, use \`/adivinhe\`.`);
    } catch (error) {
      console.error("[Adivinhe] Falha ao encerrar a partida:", error?.message || error);
      return null;
    }
  }
}

/** Covers também aparecem na busca: além do título, uma palavra do nome do artista precisa bater. */
function isCorrectTrack(track, { title, artist }) {
  const found = normalize(track.info?.title);
  if (!` ${found} `.includes(` ${normalize(title)} `)) return false;
  const words = normalize(artist).split(" ").filter((word) => word.length > 2 && !["the", "and", "banda", "grupo"].includes(word));
  const source = ` ${normalize(track.info?.author)} ${found} `;
  return (words.length ? words : [normalize(artist)]).some((word) => source.includes(` ${word} `));
}

/** Reserva o servidor antes de conectar: dois comandos juntos não abrem duas partidas. */
function startGuessGame(options) {
  const game = new GuessGame(options);
  if (game.lavalink.guessGames.has(game.guildId)) return null;
  game.lavalink.guessGames.set(game.guildId, game);
  game.done = game.run();
  return game;
}

/** Encerra quem começou, DJs, administradores e quem está sozinho com o King. */
async function handleGuessInteraction(client, interaction) {
  if (!interaction.isButton?.() || interaction.customId !== STOP_BUTTON) return false;
  const game = client.lavalink.guessGames.get(interaction.guildId);
  if (!game) {
    await interaction.reply({ content: "Esta partida já terminou.", flags: 64 }).catch(() => {});
  } else if (check_if_dj(client, interaction.member, { user: game.host })) {
    await interaction.reply({ content: "Só quem começou a partida ou um DJ pode encerrar.", flags: 64 }).catch(() => {});
  } else {
    game.stop("stopped");
    await interaction.deferUpdate().catch(() => {});
  }
  return true;
}

module.exports = {
  ALL_THEMES, DEFAULT_ROUNDS, GAME, ROUND_CHOICES, STOP_BUTTON,
  getSongs, isCorrectTrack, handleGuessInteraction, isCorrectGuess, maskTitle, startGuessGame, themes,
};
