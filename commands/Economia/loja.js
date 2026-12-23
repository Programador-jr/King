const { MessageActionRow, MessageEmbed, MessageFlags, MessageSelectMenu } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const emojis = require("../../botconfig/emojis.json");
const { badgeEmoji } = require("../../handlers/badges");
const { coins } = require("../../handlers/economyProgress");
const { GLOBAL_SHOP, KINDS, SECTIONS, describeKind, groupByRarity } = require("../../handlers/globalShop");
const { itemCode, listItems } = require("../../handlers/shop");
const { deferSlashReply } = require("../../handlers/slashCommandUtils");

/** Limites do Discord: caracteres da descrição e opções de um menu. */
const MAX_DESCRIPTION = 4096;
const MAX_OPTIONS = 25;
const ACTIVE_MS = 3 * 60 * 1000;
const FOOTER = { text: "Compre com /economia comprar e o código do item, como 3 ou G3. As artes dos banners estão no painel.", iconURL: ee.footericon };

const stockText = ({ stock }) => (stock === null ? "" : ` (${stock > 0 ? `restam ${stock.toLocaleString("pt-BR")}` : "esgotado"})`);

const itemLine = (item) => {
  const icon = item.kind === "badge" ? `${badgeEmoji(item)} ` : "";
  const details = KINDS[item.kind]?.slot ? "" : `. ${describeKind(item)}`;
  return `\`${itemCode(item)}\` ${icon}${item.name}: **${item.price.toLocaleString("pt-BR")}**${stockText(item)}${details}`;
};

/** Os itens da seção, do mais raro ao mais comum. */
const sectionLines = (items) => groupByRarity(items).flatMap((group) => [`\n**${group.label}**`, ...group.items.map(itemLine)]);

const roleLines = (items) => items.map((item) => [
  `\`${itemCode(item)}\` **${item.name}** por ${coins(item.price)}${stockText(item)}`,
  `Cargo <@&${item.roleId}>, vendido por <@${item.sellerId}>`,
  item.description
].filter(Boolean).join("\n") + "\n");

/** Junta as linhas em textos que cabem em um embed, sem cortar nenhuma ao meio. */
function paginate(lines) {
  const pages = [""];
  for (const line of lines) {
    if (pages.at(-1).length + line.length + 1 > MAX_DESCRIPTION) pages.push("");
    pages[pages.length - 1] += `${line}\n`;
  }
  return pages.map((page) => page.trim());
}

const buildEmbed = (title, description) => new MessageEmbed().setColor(ee.color).setTitle(title).setDescription(description).setFooter(FOOTER);

/** Uma entrada do menu por seção, ou mais de uma quando ela não cabe em um embed. */
function buildSections(globalItems, roles, guildName) {
  const sections = [
    ...SECTIONS.map(({ id, label, hint, has }) => ({ id, label, hint, items: globalItems.filter(has), toLines: sectionLines })),
    { id: "cargos", label: `Cargos de ${guildName}`, hint: "As moedas vão para quem vende o cargo", items: roles, toLines: roleLines }
  ].filter(({ items }) => items.length);
  const pages = sections.flatMap(({ id, label, hint, items, toLines }) => {
    const texts = paginate([`${hint}. Preços em ${emojis.King_Coin}`, ...toLines(items)]);
    return texts.map((text, index) => ({
      value: `${id}-${index}`,
      label: `${label}${texts.length > 1 ? ` (${index + 1} de ${texts.length})` : ""}`.slice(0, 100),
      embed: buildEmbed(label, text)
    }));
  });
  return { sections, pages: pages.slice(0, MAX_OPTIONS) };
}

function buildHome(sections) {
  if (!sections.length) return buildEmbed("Loja do King", "Nada à venda no momento.");
  const lines = sections.map(({ label, items }) => {
    const cheapest = Math.min(...items.map(({ price }) => price));
    return `**${label}**: ${items.length} ${items.length === 1 ? "item" : "itens"}, a partir de ${coins(cheapest)}`;
  });
  return buildEmbed("Loja do King", `Escolha uma seção no menu abaixo.\n\n${lines.join("\n")}`);
}

const buildMenu = (pages, selected) => (pages.length ? [new MessageActionRow().addComponents(new MessageSelectMenu()
  .setCustomId("loja-secao")
  .setPlaceholder("Escolha uma seção")
  .addOptions(pages.map(({ value, label }) => ({ value, label, default: value === selected }))))] : []);

module.exports = {
  name: "loja",
  category: "Economia",
  description: "Mostra a loja global e os cargos à venda, por seção e raridade.",
  aliases: ["shop", "store"],
  usage: "loja",
  cooldown: 3,
  run: async (client, message) => {
    await deferSlashReply(message);
    const [globalItems, roles] = await Promise.all([listItems(GLOBAL_SHOP), listItems(message.guild.id)]);
    const { sections, pages } = buildSections(globalItems, roles, message.guild.name);
    const reply = await message.reply({ embeds: [buildHome(sections)], components: buildMenu(pages) });
    const collector = pages.length && reply?.createMessageComponentCollector?.({ time: ACTIVE_MS });
    if (!collector) return;
    collector.on("collect", (interaction) => {
      const page = pages.find(({ value }) => value === interaction.values[0]);
      // Cada pessoa abre a própria seção: quem não usou o comando recebe a lista só para si.
      const answer = interaction.user.id === message.author.id
        ? interaction.update({ embeds: [page.embed], components: buildMenu(pages, page.value) })
        : interaction.reply({ embeds: [page.embed], flags: MessageFlags.Ephemeral });
      return answer.catch((error) => console.error("[Loja] Falha ao trocar de seção:", error?.message || error));
    });
    collector.on("end", () => reply.edit({ components: [] }).catch(() => {}));
  }
};
