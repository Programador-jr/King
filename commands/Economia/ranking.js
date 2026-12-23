const { AttachmentBuilder, MessageActionRow, MessageButton, MessageEmbed, MessageFlags, MessageSelectMenu } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { coins } = require("../../handlers/economyProgress");
const { decorateName } = require("../../handlers/globalShop");
const { describePerson, getRanking, listMemberIds } = require("../../handlers/profile");
const { renderRanking } = require("../../handlers/profileCard");
const { deferSlashReply } = require("../../handlers/slashCommandUtils");

const PAGE_SIZE = 5;
const MAX_CHOICES = 25;
const ACTIVE_MS = 3 * 60 * 1000;

const button = (id, label, style, disabled = false) => new MessageButton().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);

/** Uma página do ranking, de todos ou de um servidor, com os botões. */
async function buildPage(client, userId, { guild, page, ranking }) {
  const { rows, me } = ranking;
  const start = page * PAGE_SIZE;
  const slice = rows.slice(start, start + PAGE_SIZE).map((wallet, index) => ({ wallet, position: start + index + 1 }));
  // Quem está fora desta página aparece no fim, para sempre ver o próprio lugar.
  if (me && !slice.some(({ wallet }) => wallet.userId === userId)) slice.push({ wallet: me, position: me.position });
  const lines = await Promise.all(slice.map(async (row) => ({ ...row, ...(await describePerson(client, row.wallet.userId, { still: true })), isMe: row.wallet.userId === userId })));
  const title = guild ? `Ranking de ${guild.name}` : "Ranking global";
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const components = [
    new MessageActionRow().addComponents(
      button("ranking-global", "Global", guild ? "SECONDARY" : "PRIMARY"),
      button("ranking-servidor", "Este servidor", guild ? "PRIMARY" : "SECONDARY"),
      button("ranking-outro", "Escolher servidor", "SECONDARY"),
      button("ranking-anterior", "Anterior", "SECONDARY", page === 0),
      button("ranking-proxima", "Próxima", "SECONDARY", page >= pages - 1)
    )
  ];
  if (!lines.length) {
    return { embeds: [new MessageEmbed().setColor(ee.color).setTitle(title).setDescription("Ninguém tem King Coins aqui ainda. Comece com `/economia daily`.")], files: [], components };
  }
  try {
    const image = await renderRanking({ title, subtitle: `Página ${page + 1} de ${pages}`, rows: lines });
    return { embeds: [], files: [new AttachmentBuilder(image, { name: "ranking.webp" })], components };
  } catch (error) {
    console.error("[Ranking] Falha ao desenhar a imagem:", error);
    const text = lines.map(({ position, wallet, name }) => `\`${position}\` ${decorateName(wallet, name)}: ${coins(wallet.coins)}`).join("\n");
    return { embeds: [new MessageEmbed().setColor(ee.color).setTitle(title).setDescription(text)], files: [], components };
  }
}

const loadRanking = async (userId, guild) => getRanking(userId, guild && await listMemberIds(guild));

/** Só a pessoa vê a lista: os servidores em que ela está não são da conta do canal. */
async function chooseGuild(client, interaction) {
  const { user } = interaction;
  const guilds = [...client.guilds.cache.values()].filter((guild) => guild.members.cache.has(user.id)).slice(0, MAX_CHOICES);
  if (!guilds.length) {
    return interaction.reply({ content: "Não encontrei outros servidores seus com o King. No painel, o ranking mostra todos.", flags: MessageFlags.Ephemeral });
  }
  const menu = new MessageActionRow().addComponents(new MessageSelectMenu()
    .setCustomId("ranking-escolha")
    .setPlaceholder("Escolha o servidor")
    .addOptions(guilds.map((guild) => ({ label: guild.name.slice(0, 100), value: guild.id }))));
  await interaction.reply({ components: [menu], flags: MessageFlags.Ephemeral });
  const picker = await interaction.fetchReply();
  const collector = picker.createMessageComponentCollector({ time: ACTIVE_MS });
  collector.on("collect", async (choice) => {
    try {
      await choice.deferUpdate();
      const guild = guilds.find(({ id }) => id === choice.values[0]);
      const page = await buildPage(client, user.id, { guild, page: 0, ranking: await loadRanking(user.id, guild) });
      await choice.editReply({ ...page, attachments: [], components: [menu] });
    } catch (error) {
      console.error("[Ranking] Falha ao trocar de servidor:", error);
    }
  });
  collector.on("end", () => interaction.editReply({ components: [] }).catch(() => {}));
}

module.exports = {
  name: "ranking",
  category: "Economia",
  description: "Veja quem tem mais King Coins, no mundo todo ou por servidor.",
  aliases: ["lb", "leaderboard", "top", "rank"],
  usage: "ranking",
  cooldown: 5,
  run: async (client, message) => {
    await deferSlashReply(message);
    const userId = message.author.id;
    const view = { guild: null, page: 0, ranking: await loadRanking(userId, null) };
    const reply = await message.reply(await buildPage(client, userId, view));
    const collector = reply?.createMessageComponentCollector?.({ time: ACTIVE_MS });
    if (!collector) return;

    collector.on("collect", async (interaction) => {
      try {
        if (interaction.customId === "ranking-outro") return await chooseGuild(client, interaction);
        if (interaction.user.id !== userId) {
          return await interaction.reply({ content: "Só quem usou o comando troca esta lista. Use `/economia ranking` para abrir a sua.", flags: MessageFlags.Ephemeral });
        }
        await interaction.deferUpdate();
        if (interaction.customId === "ranking-anterior") view.page = Math.max(0, view.page - 1);
        else if (interaction.customId === "ranking-proxima") view.page += 1;
        else {
          view.guild = interaction.customId === "ranking-servidor" ? message.guild : null;
          view.page = 0;
          view.ranking = await loadRanking(userId, view.guild);
        }
        await interaction.editReply({ ...await buildPage(client, userId, view), attachments: [] });
      } catch (error) {
        console.error("[Ranking] Falha ao atualizar:", error);
      }
    });
    collector.on("end", () => reply.edit({ components: [] }).catch(() => {}));
  }
};
