const { readdirSync } = require("node:fs");
const path = require("node:path");
const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const { BADGE_ICONS, badgeImage, isDiscordEmoji } = require("../../handlers/badges");
const { GLOBAL_SHOP, KINDS, RARITIES, rarityOf } = require("../../handlers/globalShop");
const {
  MAX_ITEMS, createItem, deleteItem, findItem, findRoleProblem, listItems, parseGlobalItem, parseItem, updateItem,
} = require("../../handlers/shop");
const { getBotData } = require("../viewData");

const bannerImages = readdirSync(path.join(__dirname, "../public/banners")).map((file) => `/banners/${file}`);

/** Loja de cargos de cada servidor e, para o dono do bot, a loja global. */
module.exports = ({ client, websiteInfo, checkAuth, checkDevAuth, resolveCallbackForRequest }) => {
    const router = express.Router();
    const base = "/dashboard/:guildID/shop";
    const globalBase = "/dev/shop";

    const checkManager = async (req, res, next) => {
      const deny = (message) => res.redirect("/dashboard?error=" + encodeURIComponent(message));
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return deny("Servidor não encontrado");
      const member = guild.members.cache.get(req.user.id) || await guild.members.fetch(req.user.id).catch(() => null);
      if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) return deny("Você não tem permissão para isso");
      Object.assign(res.locals, { guild, member, shopId: guild.id, shopUrl: `/dashboard/${guild.id}/shop` });
      return next();
    };
    const useGlobalShop = (req, res, next) => {
      Object.assign(res.locals, { shopId: GLOBAL_SHOP, shopUrl: globalBase });
      return next();
    };
    const back = (res, type, message) => res.redirect(`${res.locals.shopUrl}?${type}=${encodeURIComponent(message)}`);
    const withErrors = (handler) => (req, res) => handler(req, res).catch((error) => {
      console.error("[Loja] Erro no painel:", error);
      return back(res, "error", "Não foi possível salvar. Tente de novo.");
    });
    const renderShop = async (req, res, data) => res.render("shop", {
      req, user: req.user, bot: getBotData(client), websiteInfo, BotConfig,
      Permissions: PermissionFlagsBits, callback: resolveCallbackForRequest(req),
      items: await listItems(res.locals.shopId), maxItems: res.locals.shopId === GLOBAL_SHOP ? Infinity : MAX_ITEMS, base: res.locals.shopUrl,
      guild: null, kinds: null, roles: [], channels: [], logChannelId: "", ...data,
    });

    router.get(base, checkAuth, checkManager, async (req, res, next) => {
      try {
        const { guild, member } = res.locals;
        const channels = guild.channels.cache.filter((channel) => channel.isTextBased?.() && !channel.isThread?.());
        const sellerName = async (id) => {
          const user = id && (client.users.cache.get(id) || await client.users.fetch(id).catch(() => null));
          return user?.username || id || "ninguém";
        };
        await renderShop(req, res, {
          guild,
          items: await Promise.all((await listItems(guild.id)).map(async (item) => ({
            ...item,
            sellerName: await sellerName(item.sellerId),
            roleName: guild.roles.cache.get(item.roleId)?.name || "cargo apagado",
            problem: findRoleProblem(guild, item.roleId),
          }))),
          roles: [...guild.roles.cache.values()].filter((role) => !findRoleProblem(guild, role.id, member))
            .sort((a, b) => b.position - a.position),
          channels: [...channels.values()],
          logChannelId: client.settings.get(guild.id, "shopLogChannelId") || "",
        });
      } catch (error) {
        next(error);
      }
    });

    router.get(globalBase, checkDevAuth, useGlobalShop, (req, res, next) => renderShop(req, res, { kinds: KINDS, badgeIcons: BADGE_ICONS, badgeImage, isDiscordEmoji, rarities: RARITIES, rarityOf, bannerImages }).catch(next));

    /** Criar, editar e remover funcionam igual nas duas lojas; só mudam o acesso e a validação. */
    const addItemRoutes = (root, guards, { parseNew, parseEdit }) => {
      router.post(`${root}/items`, guards, withErrors(async (req, res) => {
        const { item, error } = parseNew(req, res);
        if (error) return back(res, "error", error);
        return await createItem(res.locals.shopId, item)
          ? back(res, "saved", "Item adicionado.")
          : back(res, "error", `A loja aceita até ${MAX_ITEMS} itens.`);
      }));

      router.post(`${root}/items/:number`, guards, withErrors(async (req, res) => {
        const { shopId } = res.locals;
        const number = Number(req.params.number) || 0;
        const current = await findItem(shopId, number);
        if (!current) return back(res, "error", "Este item não existe mais.");
        const { item, error } = parseEdit(req, res, current);
        if (error) return back(res, "error", error);
        return await updateItem(shopId, number, item)
          ? back(res, "saved", "Item atualizado.")
          : back(res, "error", "Este item não existe mais.");
      }));

      router.post(`${root}/items/:number/delete`, guards, withErrors(async (req, res) => {
        await deleteItem(res.locals.shopId, Number(req.params.number) || 0);
        return back(res, "saved", "Item removido.");
      }));
    };

    const parseRole = (req, { locals }) => parseItem(locals.guild, locals.member, req.body);
    addItemRoutes(base, [checkAuth, checkManager], {
      parseNew: (req, res) => {
        const { item, error } = parseRole(req, res);
        // Quem cadastra é quem recebe. Editar depois não muda isso.
        return error ? { error } : { item: { ...item, sellerId: req.user.id } };
      },
      parseEdit: parseRole,
    });
    addItemRoutes(globalBase, [checkDevAuth, useGlobalShop], {
      parseNew: (req) => parseGlobalItem(String(req.body?.kind || ""), req.body),
      parseEdit: (req, _res, current) => parseGlobalItem(current.kind, req.body),
    });

    router.post(`${base}/settings`, checkAuth, checkManager, withErrors(async (req, res) => {
      const { guild } = res.locals;
      const channelId = String(req.body?.logChannelId || "").trim();
      const channel = guild.channels.cache.get(channelId);
      if (channelId && !(channel?.isTextBased?.() && channel.permissionsFor(client.user)?.has(["ViewChannel", "SendMessages", "EmbedLinks"]))) {
        return back(res, "error", "Não consigo enviar mensagens neste canal.");
      }
      client.settings.set(guild.id, channelId || null, "shopLogChannelId");
      return back(res, "saved", "Canal salvo.");
    }));

    return router;
};
