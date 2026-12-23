const express = require("express");
const { getBotBan } = require("../../handlers/devUtils");
const { recordProgress } = require("../../handlers/economyProgress");
const { GLOBAL_SHOP, KINDS, describeKind, listCosmetics, toggleEquipped } = require("../../handlers/globalShop");
const {
  getAvatarSpot, getDailyGoals, getPublicProfile, getRanking, isEpicBanner, listBoughtRoles, listGuildsWithRoles, listMemberIds, listSharedGuilds,
} = require("../../handlers/profile");
const { buyItem, findRoleProblem, itemCode, listItems, parseItemCode } = require("../../handlers/shop");
const { getBotData } = require("../viewData");

/** As regras respondem com a formatação do Discord; aqui ela vira texto comum. */
const toPlainText = (text) => text.replace(/<a?:\w+:\d+>/g, "King Coins").replace(/\*\*|`/g, "");

/** Perfil da pessoa: saldo, metas, itens, loja e ranking. */
module.exports = ({ client, websiteInfo, checkAuth, resolveCallbackForRequest }) => {
    const router = express.Router();

    const fetchUser = async (id) => client.users.cache.get(id) || client.users.fetch(id).catch(() => null);
    const presentUser = async (id) => {
      const user = await fetchUser(id);
      return { id, name: user?.globalName || user?.username || "Usuário desconhecido", avatar: user?.displayAvatarURL({ size: 256 }) || "https://cdn.discordapp.com/embed/avatars/0.png" };
    };
    const render = (req, res, page, data) => res.render("profile", {
      req, user: req.user, bot: getBotData(client), websiteInfo, callback: resolveCallbackForRequest(req),
      page, isOwner: true, avatarSpot: getAvatarSpot(data.profile.wallet?.banner?.image), format: (value) => Number(value || 0).toLocaleString("pt-BR"), ...data,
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
    const emptyProfile = { wallet: null, position: null, achievements: [] };
    const isEquipped = (wallet, kind, number) => Boolean(KINDS[kind].slot) && wallet?.[KINDS[kind].slot]?.number === number;
    const loadHeader = async (userId) => ({ person: await presentUser(userId), profile: await getPublicProfile(userId) || emptyProfile });

    router.get("/perfil", checkAuth, withErrors(async (req, res) => {
      const { id } = req.user;
      const [header, goals, cosmetics, roles] = await Promise.all([loadHeader(id), getDailyGoals(id), listCosmetics(id), listBoughtRoles(id)]);
      return render(req, res, "overview", {
        ...header, goals, kinds: KINDS,
        cosmetics: cosmetics.map((item) => ({ ...item, equipped: isEquipped(header.profile.wallet, item.kind, item.itemNumber) })),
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
      const owned = new Set(cosmetics.map(({ itemNumber }) => itemNumber));
      return render(req, res, "shop", {
        ...header, guilds, guild, kinds: KINDS,
        items: items.map((item) => ({ ...item, code: itemCode(item), epic: isEpicBanner(item.image), details: describeKind(item), owned: owned.has(item.number), equipped: isEquipped(header.profile.wallet, item.kind, item.number) })),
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
      const guild = guilds.find((item) => item.id === req.query.servidor) || null;
      const { rows, me } = await getRanking(id, guild && await listMemberIds(guild));
      return render(req, res, "ranking", {
        ...header, guilds, guild, me,
        rows: await Promise.all(rows.map(async (row) => ({ ...row, person: await presentUser(row.userId) }))),
      });
    }));

    router.get("/perfil/u/:id", checkAuth, withErrors(async (req, res) => {
      const { id } = req.params;
      if (id === req.user.id) return res.redirect("/perfil");
      const profile = /^\d{17,20}$/.test(id) ? await getPublicProfile(id) : null;
      if (!profile) return back(res, "/perfil/ranking", "error", "Este perfil não existe.");
      return render(req, res, "overview", { person: await presentUser(id), profile, isOwner: false });
    }));

    router.post("/perfil/comprar", checkAuth, denyBanned, withFeedback("/perfil/loja", async (req, res) => {
      const { id } = req.user;
      const code = parseItemCode(req.body?.codigo);
      const guild = code && !code.isGlobal ? client.guilds.cache.get(String(req.body?.servidor || "")) : null;
      const path = guild ? `/perfil/loja?servidor=${guild.id}` : "/perfil/loja";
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

    router.post("/perfil/equipar", checkAuth, denyBanned, withFeedback("/perfil", async (req, res) => {
      const path = req.body?.origem === "loja" ? "/perfil/loja" : "/perfil";
      const result = await toggleEquipped(req.user.id, Number(req.body?.numero) || 0);
      if (result.error) return back(res, path, "error", result.error);
      return back(res, path, "success", `${result.item.name} ${result.equipped ? "equipado" : "guardado"}.`);
    }));

    return router;
};
