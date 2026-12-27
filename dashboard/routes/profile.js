const express = require("express");
const { ShopItem } = require("../../databases/shop");
const { getBotBan } = require("../../handlers/devUtils");
const { getMusicHistory, recordProgress } = require("../../handlers/economyProgress");
const { badgeImage } = require("../../handlers/badges");
const { getAvatarSpot } = require("../../handlers/banners");
const { GLOBAL_SHOP, KINDS, SECTIONS, describeKind, groupByRarity, listCosmetics, toggleEquipped } = require("../../handlers/globalShop");
const {
  describePerson, getDailyGoals, getGameStats, getPublicProfile, getRanking, listBoughtRoles, listGuildsWithRoles, listMemberIds, listSharedGuilds, searchPeople, suggestPeople,
} = require("../../handlers/profile");
const { findRecipient, parseGift, sendGift } = require("../../handlers/gifts");
const { buyItem, findRoleProblem, itemCode, listItems, parseItemCode } = require("../../handlers/shop");
const { getBotData } = require("../viewData");

/** As regras respondem com a formatação do Discord; aqui ela vira texto comum. */
const toPlainText = (text) => text.replace(/<a?:\w+:\d+>/g, "King Coins").replace(/\*\*|`/g, "");

const ROLE_SECTION = { id: "cargos", label: "Cargos", hint: "As moedas vão para quem vende o cargo", icon: "user-tag" };
const COIN_SECTION = { id: "moedas", label: "King Coins", icon: "coins" };
/** Só aceita seções que existem, porque o valor volta para o endereço. */
const readSection = (value) => [...SECTIONS, ROLE_SECTION, COIN_SECTION].find(({ id }) => id === value);

/** Perfil da pessoa: saldo, metas, itens, loja e ranking. */
module.exports = ({ client, websiteInfo, checkAuth, resolveCallbackForRequest }) => {
    const router = express.Router();

    const render = (req, res, page, data) => res.render("profile", {
      req, user: req.user, bot: getBotData(client), websiteInfo, callback: resolveCallbackForRequest(req),
      page, isOwner: true, badgeImage, avatarSpot: getAvatarSpot(data.profile.wallet?.banner?.image), format: (value) => Number(value || 0).toLocaleString("pt-BR"), ...data,
    });
    const withErrors = (handler) => (req, res, next) => handler(req, res).catch(next);
    /** Volta para uma página do perfil com um aviso, que o cabeçalho mostra. */
    const back = (res, path, type, message) => res.redirect(`${path}${path.includes("?") ? "&" : "?"}${type}=${encodeURIComponent(toPlainText(message))}`);
    const withFeedback = (path, handler) => (req, res) => handler(req, res).catch((error) => {
      console.error("[Perfil] Erro no painel:", error);
      return back(res, path, "error", "Não foi possível concluir. Tente de novo.");
    });
    const denyBanned = async (req, res, next) => {
      const ban = await getBotBan(req.user.id).catch(() => null);
      return ban ? back(res, "/perfil", "error", "Você está impedido de usar o King.") : next();
    };
    const shopPath = (req) => {
      const section = readSection(req.body?.secao);
      return section ? `/perfil/loja?secao=${section.id}` : "/perfil/loja";
    };
    const isBannerSection = ({ id }) => ["molduras", "banners"].includes(id);
    /** Itens da loja com o que as telas mostram; owned vale para o dono de "cosmetics". */
    const listGoods = (items, cosmetics) => {
      const owned = new Set(cosmetics.map(({ itemNumber }) => itemNumber));
      return items.map((item) => ({ ...item, code: itemCode(item), details: describeKind(item), owned: owned.has(item.number) }));
    };
    const emptyProfile = { wallet: null, position: null, achievements: [] };
    const isEquipped = (wallet, kind, number) => Boolean(KINDS[kind].slot) && wallet?.[KINDS[kind].slot]?.number === number;
    const loadHeader = async (userId) => ({ person: await describePerson(client, userId), profile: await getPublicProfile(userId) || emptyProfile });

    router.get("/perfil", checkAuth, withErrors(async (req, res) => {
      const { id } = req.user;
      const [header, goals, cosmetics, roles, music] = await Promise.all([loadHeader(id), getDailyGoals(id), listCosmetics(id), listBoughtRoles(id), getMusicHistory(id)]);
      return render(req, res, "overview", {
        ...header, goals, music, kinds: KINDS, activity: await getGameStats(id, header.profile.wallet),
        cosmetics: await Promise.all(cosmetics.map(async (item) => ({
          ...item,
          equipped: isEquipped(header.profile.wallet, item.kind, item.itemNumber),
          giftedByName: item.giftedBy && (await describePerson(client, item.giftedBy)).name,
        }))),
        roles: roles.map((item) => {
          const guild = client.guilds.cache.get(item.guildId);
          return { ...item, guildName: guild?.name || "Servidor sem o King", roleName: guild?.roles.cache.get(item.roleId)?.name || item.name };
        }),
      });
    }));

    router.get("/perfil/loja", checkAuth, withErrors(async (req, res) => {
      const { id } = req.user;
      const [header, items, cosmetics, guilds] = await Promise.all([
        loadHeader(id), listItems(GLOBAL_SHOP), listCosmetics(id), listSharedGuilds(client, req.user).then(listGuildsWithRoles),
      ]);
      const guild = guilds.find((item) => item.id === req.query.servidor) || guilds[0] || null;
      const member = guild && (guild.members.cache.get(id) || await guild.members.fetch(id));
      const sections = [
        ...SECTIONS.map((item) => ({ ...item, count: items.filter(item.has).length })).filter(({ count }) => count),
        { ...ROLE_SECTION, count: guilds.length ? await ShopItem.countDocuments({ guildId: { $in: guilds.map((item) => item.id) } }) : 0 },
      ];
      const section = sections.find((item) => item.id === req.query.secao) || (req.query.servidor ? ROLE_SECTION : sections[0]);
      const listed = section.has ? listGoods(items.filter(section.has), cosmetics).map((item) => ({
        ...item,
        equipped: isEquipped(header.profile.wallet, item.kind, item.number),
      })) : [];
      return render(req, res, "shop", {
        ...header, guilds, guild, kinds: KINDS, sections, section, groups: groupByRarity(listed), isBanner: isBannerSection(section),
        roles: guild ? (await listItems(guild.id)).map((item) => ({
          ...item,
          code: itemCode(item),
          roleName: guild.roles.cache.get(item.roleId)?.name || "cargo apagado",
          owned: member.roles.cache.has(item.roleId),
          selling: item.sellerId === id,
          unavailable: Boolean(findRoleProblem(guild, item.roleId)),
        })) : [],
      });
    }));

    router.get("/perfil/ranking", checkAuth, withErrors(async (req, res) => {
      const { id } = req.user;
      const [header, guilds] = await Promise.all([loadHeader(id), listSharedGuilds(client, req.user)]);
      const scope = req.query.escopo === "servidores" ? "servidores" : "global";
      const guild = scope === "servidores" ? guilds.find((item) => item.id === req.query.servidor) || guilds[0] || null : null;
      const { rows, me } = scope === "servidores" && !guild ? { rows: [], me: null } : await getRanking(id, guild && await listMemberIds(guild));
      return render(req, res, "ranking", {
        ...header, guilds, guild, scope, me,
        rows: await Promise.all(rows.map(async (wallet, index) => ({
          wallet, position: index + 1, avatarSpot: getAvatarSpot(wallet.banner?.image), person: await describePerson(client, wallet.userId),
        }))),
      });
    }));

    router.get("/perfil/presentear", checkAuth, withErrors(async (req, res) => {
      const { id } = req.user;
      const recipientId = String(req.query.para || "");
      const search = recipientId ? "" : String(req.query.busca || "").trim();
      if (recipientId) {
        const { error } = await findRecipient(client, id, recipientId);
        if (error) return back(res, "/perfil/presentear", "error", error);
      }
      const [header, items, cosmetics, recipient, people] = await Promise.all([
        loadHeader(id), listItems(GLOBAL_SHOP), recipientId ? listCosmetics(recipientId) : [],
        recipientId ? describePerson(client, recipientId) : null, search ? searchPeople(client, req.user, search) : [],
      ]);
      const suggested = recipient || search ? null : await suggestPeople(client, req.user, header.profile.wallet?.recentGifts);
      const sections = [COIN_SECTION, ...SECTIONS.filter((item) => items.some(item.has))];
      const goods = listGoods(items, cosmetics);
      const chosen = goods.find(({ code }) => code === req.query.item) || null;
      const section = sections.find((item) => (chosen ? item.has?.(chosen) : item.id === req.query.secao)) || COIN_SECTION;
      return render(req, res, "gift", {
        ...header, kinds: KINDS, sections, section, recipient, people, suggested, search, chosen, isBanner: isBannerSection(section),
        groups: groupByRarity(chosen ? [chosen] : goods.filter((item) => section.has?.(item))),
      });
    }));

    router.get("/perfil/u/:id", checkAuth, withErrors(async (req, res) => {
      const { id } = req.params;
      if (id === req.user.id) return res.redirect("/perfil");
      const profile = /^\d{17,20}$/.test(id) ? await getPublicProfile(id) : null;
      if (!profile) return back(res, "/perfil/ranking", "error", "Este perfil não existe.");
      const [person, activity, cosmetics] = await Promise.all([describePerson(client, id), getGameStats(id, profile.wallet), listCosmetics(id)]);
      return render(req, res, "overview", {
        person, profile, activity, kinds: KINDS, isOwner: false,
        cosmetics: cosmetics.map((item) => ({ ...item, equipped: isEquipped(profile.wallet, item.kind, item.itemNumber) })),
      });
    }));

    router.post("/perfil/comprar", checkAuth, denyBanned, withFeedback("/perfil/loja", async (req, res) => {
      const { id } = req.user;
      const code = parseItemCode(req.body?.codigo);
      const guild = code && !code.isGlobal ? client.guilds.cache.get(String(req.body?.servidor || "")) : null;
      const path = guild ? `/perfil/loja?secao=cargos&servidor=${guild.id}` : shopPath(req);
      if (!code || (!code.isGlobal && !guild)) return back(res, path, "error", "Este item não existe na loja.");
      // Busca de novo no Discord: o cargo só pode ir para quem ainda está no servidor.
      const buyer = code.isGlobal
        ? { id, user: { id, tag: req.user.username } }
        : await guild.members.fetch({ user: id, force: true }).catch(() => null);
      if (!buyer) return back(res, "/perfil/loja", "error", "Você não está mais neste servidor.");

      const result = await buyItem(client, buyer, code);
      if (result.error) return back(res, path, "error", result.error);
      const { quests, achievements } = await recordProgress(id, { stats: { purchases: 1 } });
      const rewards = [...quests, ...achievements].map(({ name, reward }) => ` Meta concluída: ${name}, com ${reward} King Coins.`);
      return back(res, path, "success", `Você comprou ${result.item.name}.${rewards.join("")}`);
    }));

    router.post("/perfil/presentear", checkAuth, denyBanned, withFeedback("/perfil/presentear", async (req, res) => {
      const { id } = req.user;
      const recipientId = String(req.body?.para || "");
      const section = readSection(req.body?.secao) || COIN_SECTION;
      const path = /^\d{17,20}$/.test(recipientId) ? `/perfil/presentear?para=${recipientId}&secao=${section.id}` : "/perfil/presentear";
      const gift = parseGift(req.body?.presente);
      if (!gift) return back(res, path, "error", "Informe uma quantia inteira maior que zero ou escolha um item.");
      const sender = client.users.cache.get(id) || await client.users.fetch(id).catch(() => null) || { id, username: req.user.username };
      const { error, recipient, amount, item, notified } = await sendGift(client, sender, recipientId, gift);
      if (error) return back(res, path, "error", error);
      if (item) await recordProgress(id, { stats: { purchases: 1 } });
      const name = recipient.globalName || recipient.username;
      const what = item ? item.name : `${amount.toLocaleString("pt-BR")} King Coins`;
      return back(res, path, "success", `Você enviou ${what} para ${name}. ${notified ? "O King já avisou no Discord." : "O King não conseguiu avisar, porque a pessoa não aceita mensagens privadas."}`);
    }));

    router.post("/perfil/equipar", checkAuth, denyBanned, withFeedback("/perfil", async (req, res) => {
      const path = req.body?.origem === "loja" ? shopPath(req) : "/perfil";
      const result = await toggleEquipped(req.user.id, Number(req.body?.numero) || 0);
      if (result.error) return back(res, path, "error", result.error);
      return back(res, path, "success", `${result.item.name} ${result.equipped ? "equipado" : "guardado"}.`);
    }));

    return router;
};
