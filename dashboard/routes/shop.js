const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const { MAX_ITEMS, createItem, deleteItem, findRoleProblem, listItems, parseItem, updateItem } = require("../../handlers/shop");
const { getBotData } = require("../viewData");

/** Itens e cargos da loja do servidor. */
module.exports = ({ client, websiteInfo, checkAuth, resolveCallbackForRequest }) => {
    const router = express.Router();
    const base = "/dashboard/:guildID/shop";

    const checkManager = async (req, res, next) => {
      const deny = (message) => res.redirect("/dashboard?error=" + encodeURIComponent(message));
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return deny("Servidor não encontrado");
      const member = guild.members.cache.get(req.user.id) || await guild.members.fetch(req.user.id).catch(() => null);
      if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) return deny("Você não tem permissão para isso");
      Object.assign(res.locals, { guild, member });
      return next();
    };
    const back = (res, type, message) => res.redirect(`/dashboard/${res.locals.guild.id}/shop?${type}=${encodeURIComponent(message)}`);
    const withErrors = (handler) => (req, res) => handler(req, res).catch((error) => {
      console.error("[Loja] Erro no painel:", error);
      return back(res, "error", "Não foi possível salvar. Tente de novo.");
    });

    router.get(base, checkAuth, checkManager, async (req, res, next) => {
      try {
        const { guild, member } = res.locals;
        const channels = guild.channels.cache.filter((channel) => channel.isTextBased?.() && !channel.isThread?.());
        res.render("shop", {
          req, user: req.user, guild, bot: getBotData(client), websiteInfo, BotConfig,
          Permissions: PermissionFlagsBits, callback: resolveCallbackForRequest(req),
          items: (await listItems(guild.id)).map((item) => ({
            ...item,
            roleName: item.roleId ? guild.roles.cache.get(item.roleId)?.name || "cargo apagado" : null,
            problem: item.roleId ? findRoleProblem(guild, item.roleId) : null,
          })),
          maxItems: MAX_ITEMS,
          roles: [...guild.roles.cache.values()].filter((role) => !findRoleProblem(guild, role.id, member))
            .sort((a, b) => b.position - a.position),
          channels: [...channels.values()],
          logChannelId: client.settings.get(guild.id, "shopLogChannelId") || "",
        });
      } catch (error) {
        next(error);
      }
    });

    router.post(`${base}/items`, checkAuth, checkManager, withErrors(async (req, res) => {
      const { guild, member } = res.locals;
      const { item, error } = parseItem(guild, member, req.body);
      if (error) return back(res, "error", error);
      return await createItem(guild.id, item)
        ? back(res, "saved", "Item adicionado.")
        : back(res, "error", `A loja aceita até ${MAX_ITEMS} itens.`);
    }));

    router.post(`${base}/items/:number`, checkAuth, checkManager, withErrors(async (req, res) => {
      const { guild, member } = res.locals;
      const { item, error } = parseItem(guild, member, req.body);
      if (error) return back(res, "error", error);
      return await updateItem(guild.id, Number(req.params.number) || 0, item)
        ? back(res, "saved", "Item atualizado.")
        : back(res, "error", "Este item não existe mais.");
    }));

    router.post(`${base}/items/:number/delete`, checkAuth, checkManager, withErrors(async (req, res) => {
      await deleteItem(res.locals.guild.id, Number(req.params.number) || 0);
      return back(res, "saved", "Item removido.");
    }));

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
