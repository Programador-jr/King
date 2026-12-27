/** Botões de voto e lembrete por mensagem privada, um por voto e só para quem pediu. */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const ee = require("../botconfig/embed.json");
const emojis = require("../botconfig/emojis.json");
const VoteReminder = require("../databases/voteReminder");
const { BASE_REWARD, VOTE_COOLDOWN_MS, getLastVote } = require("./voteReward");

const REMIND_ON = "king-vote:remind-on";
const REMIND_OFF = "king-vote:remind-off";
const CHECK_INTERVAL_MS = 60 * 1000;
const MAX_PER_CHECK = 20;
/** Resposta do Discord para quem não aceita mensagens privadas ou bloqueou o bot. */
const CANNOT_DM = 50007;

const getVoteUrl = (client) => `https://top.gg/bot/${process.env.TOPGG_BOT_ID || client.user.id}/vote`;
const voteButton = (client) => new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(getVoteUrl(client)).setEmoji(emojis.King_Coin).setLabel(`Votar e ganhar ${BASE_REWARD}`);
const remindButton = () => new ButtonBuilder().setCustomId(REMIND_ON).setStyle(ButtonStyle.Secondary).setLabel("Me lembrar de votar");
const stopButton = () => new ButtonBuilder().setCustomId(REMIND_OFF).setStyle(ButtonStyle.Secondary).setLabel("Parar lembretes");
const row = (buttons) => (buttons.length ? [new ActionRowBuilder().addComponents(buttons)] : []);

/** Quando a pessoa pode votar de novo, ou null se já pode. */
async function getNextVoteAt(userId) {
  const lastVote = await getLastVote(userId);
  const next = lastVote ? new Date(lastVote.votedAt).getTime() + VOTE_COOLDOWN_MS : 0;
  return next > Date.now() ? new Date(next) : null;
}

/**
 * Botões para a pessoa: votar só aparece quando ela já pode, e o lembrete só enquanto está desligado.
 * manage mostra sempre o link e permite desligar o lembrete.
 */
async function createVoteButtons(client, userId, { manage = false } = {}) {
  try {
    const [nextVoteAt, reminder] = await Promise.all([getNextVoteAt(userId), VoteReminder.exists({ userId })]);
    return row([
      ...(manage || !nextVoteAt ? [voteButton(client)] : []),
      ...(reminder ? (manage ? [stopButton()] : []) : [remindButton()]),
    ]);
  } catch (error) {
    console.error("[Lembrete] Falha ao montar os botões de voto:", error?.message || error);
    return row([voteButton(client)]);
  }
}

/** Agenda o lembrete depois de um voto. Não faz nada para quem não pediu. */
async function scheduleReminder(userId, votedAt = Date.now()) {
  await VoteReminder.updateOne({ userId }, { $set: { remindAt: new Date(new Date(votedAt).getTime() + VOTE_COOLDOWN_MS) } });
}

/** Os botões também funcionam na mensagem privada, onde não há servidor. */
async function handleVoteReminderInteraction(client, interaction) {
  if (!interaction.isButton?.() || ![REMIND_ON, REMIND_OFF].includes(interaction.customId)) return false;
  const userId = interaction.user.id;
  try {
    await interaction.deferReply({ flags: 64 });
    if (interaction.customId === REMIND_OFF) {
      await VoteReminder.deleteOne({ userId });
      await interaction.editReply({ content: "Lembretes de voto desligados." });
      return true;
    }
    const nextVoteAt = await getNextVoteAt(userId);
    await VoteReminder.updateOne({ userId }, { $set: { remindAt: nextVoteAt } }, { upsert: true });
    const when = nextVoteAt
      ? `Aviso você <t:${Math.floor(nextVoteAt.getTime() / 1000)}:R>, quando puder votar de novo.`
      : "Você já pode votar agora. Depois de cada voto, aviso quando der para votar de novo.";
    await interaction.editReply({
      content: `Lembretes ligados. ${when}\nEles chegam por mensagem privada, então deixe as suas abertas.`,
      components: row([...(nextVoteAt ? [] : [voteButton(client)]), stopButton()]),
    });
  } catch (error) {
    console.error("[Lembrete] Falha ao mudar o lembrete:", error?.message || error);
    if (interaction.deferred) await interaction.editReply({ content: "Não consegui mudar o lembrete agora. Tente de novo em instantes." }).catch(() => {});
  }
  return true;
}

const createReminder = (client) => ({
  embeds: [new EmbedBuilder().setColor(ee.color).setTitle("Já dá para votar de novo")
    .setDescription(`Seu voto ajuda o King a crescer e vale **${BASE_REWARD}** ${emojis.King_Coin}.`)
    .setFooter({ text: ee.footertext, iconURL: ee.footericon })],
  components: row([voteButton(client), stopButton()]),
});

/** Envia os lembretes vencidos. remindAt é limpo antes do envio, para nunca mandar o mesmo duas vezes. */
async function sendDueReminders(client) {
  for (let sent = 0; sent < MAX_PER_CHECK; sent += 1) {
    const reminder = await VoteReminder.findOneAndUpdate({ remindAt: { $lte: new Date() } }, { $set: { remindAt: null } });
    if (!reminder) return;
    const { userId } = reminder;
    try {
      // Pode ter votado de novo antes do aviso: o voto novo já agenda o próximo.
      if (await getNextVoteAt(userId)) continue;
      const user = await client.users.fetch(userId);
      await user.send(createReminder(client));
    } catch (error) {
      if (error?.code === CANNOT_DM) await VoteReminder.deleteOne({ userId });
      else console.error("[Lembrete] Falha ao avisar sobre o voto:", error?.message || error);
    }
  }
}

function startVoteReminders(client) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    await sendDueReminders(client).catch((error) => console.error("[Lembrete] Falha ao buscar os lembretes:", error?.message || error));
    running = false;
  }, CHECK_INTERVAL_MS);
  timer.unref?.();
  return timer;
}

module.exports = { REMIND_OFF, REMIND_ON, createVoteButtons, handleVoteReminderInteraction, scheduleReminder, sendDueReminders, startVoteReminders };
