const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { formatNumber, parseWhole } = require("../../handlers/numbers");
const { isDeveloper, applyBotBan, revokeBotBan, addKingCoins, removeKingCoins } = require("../../handlers/devUtils");
const BotBan = require("../../databases/botBan");
const UserCoins = require("../../databases/kingcoin");
const GuildAudit = require("../../databases/guildAudit");
const BotMetrics = require("../../databases/botMetrics");
const GuildStats = require("../../databases/infos");
const CasinoHistory = require("../../databases/casinoHistory");
const { getBotData } = require("../viewData");

/** Area restrita aos desenvolvedores. */
module.exports = ({
  client,
  websiteInfo,
  getAuditEntries,
  checkDevAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();

    router.get("/dev", checkDevAuth, async (req, res) => {
      const recentBans = await BotBan.find().sort({ updatedAt: -1 }).limit(20).lean();
      const recentBalances = await UserCoins.find().sort({ updatedAt: -1 }).limit(20).lean();
      const topBalances = await UserCoins.find().sort({ coins: -1 }).limit(25).lean();
      const recentGuildEvents = await GuildAudit.find().sort({ createdAt: -1 }).limit(20).lean();
      const currentGuilds = client.guilds.cache
        .map((guild) => ({
          id: guild.id,
          name: guild.name,
          memberCount: guild.memberCount || 0,
          createdTimestamp: guild.createdTimestamp || 0,
          joinedTimestamp: guild.joinedTimestamp || 0,
          iconURL: guild.iconURL({ dynamic: true, size: 64 })
        }))
        .sort((a, b) => b.memberCount - a.memberCount);

      const bannedUsers = await Promise.all(recentBans.map(async (entry) => {
        const user = await client.users.fetch(entry.userId).catch(() => null);
        const bannedBy = await client.users.fetch(entry.bannedBy).catch(() => null);
        return {
          ...entry,
          userTag: user?.tag || entry.userId,
          bannedByTag: bannedBy?.tag || entry.bannedBy,
          durationLabel: entry.durationLabel || (entry.expiresAt ? new Date(entry.expiresAt).toLocaleString('pt-BR') : 'Permanente')
        };
      }));

      const balanceUsers = await Promise.all(recentBalances.map(async (entry) => {
        const user = await client.users.fetch(entry.userId).catch(() => null);
        return {
          ...entry,
          userTag: user?.tag || entry.userId
        };
      }));

      const topBalanceUsers = await Promise.all(topBalances.map(async (entry) => {
        const user = await client.users.fetch(entry.userId).catch(() => null);
        return {
          ...entry,
          userTag: user?.tag || entry.userId
        };
      }));

      const stats = {
        guildCount: client.guilds.cache.size,
        userCacheCount: client.users.cache.size,
        commandCount: client.commands.filter((cmd) => String(cmd.category || "").toLowerCase() !== "dev").size,
        bannedCount: await BotBan.countDocuments(),
        totalCoins: topBalances.reduce((sum, entry) => sum + Number(entry.coins || 0), 0)
      };

      // Analytics data for charts
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      const [
        guildActivity,
        allGuildStats,
        kcDistributionRaw,
        casinoStats,
        latestMetrics
      ] = await Promise.all([
        GuildAudit.aggregate([
          { $match: { createdAt: { $gte: thirtyDaysAgo } } },
          { $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            joins: { $sum: { $cond: [{ $eq: ["$action", "join"] }, 1, 0] } },
            leaves: { $sum: { $cond: [{ $eq: ["$action", "leave"] }, 1, 0] } }
          }},
          { $sort: { _id: 1 } }
        ]),
        GuildStats.find().lean(),
        UserCoins.aggregate([
          {
            $bucket: {
              groupBy: "$coins",
              boundaries: [0, 100, 1000, 5000, 10000, 50000, 1000000],
              default: "Other",
              output: { count: { $sum: 1 } }
            }
          }
        ]),
        CasinoHistory.aggregate([
          { $match: { createdAt: { $gte: thirtyDaysAgo } } },
          { $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            wins: { $sum: { $cond: [{ $eq: ["$outcome", "win"] }, 1, 0] } },
            losses: { $sum: { $cond: [{ $eq: ["$outcome", "loss"] }, 1, 0] } },
            totalBets: { $sum: "$bet" }
          }},
          { $sort: { _id: 1 } }
        ]),
        BotMetrics.findOne().sort({ createdAt: -1 }).lean()
      ]);

      // Process top commands from guild stats
      const commandCounts = {};
      allGuildStats.forEach(stat => {
        if (stat.topCommands && typeof stat.topCommands === 'object') {
          Object.entries(stat.topCommands).forEach(([cmd, count]) => {
            commandCounts[cmd] = (commandCounts[cmd] || 0) + count;
          });
        }
      });
      const topCommands = Object.entries(commandCounts)
        .map(([command, count]) => ({ _id: command, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

      // Map KC distribution bucket IDs to labels
      const kcLabels = {
        0: '0-100',
        100: '100-1K',
        1000: '1K-5K',
        5000: '5K-10K',
        10000: '10K-50K',
        50000: '50K+'
      };
      const kcDistribution = kcDistributionRaw.map(item => ({
        _id: typeof item._id === 'number' ? (kcLabels[item._id] || `Range ${item._id}`) : (item._id === 'Other' ? 'Outros' : item._id),
        count: item.count
      }));

      // Performance metrics
      const memoryUsage = process.memoryUsage();
      const performanceMetrics = {
        uptime: latestMetrics?.uptime || Math.floor(process.uptime()),
        ping: latestMetrics?.ping || client.ws.ping || 0,
        memory: {
          heapUsed: latestMetrics?.memoryUsed || memoryUsage.heapUsed,
          heapTotal: latestMetrics?.memoryTotal || memoryUsage.heapTotal
        },
        commandsPerMinute: latestMetrics?.commandsPerMinute || 0,
        guildCount: client.guilds.cache.size,
        userCount: client.users.cache.size
      };

      res.render("dev", {
        req,
        user: req.isAuthenticated() ? req.user : null,
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
        callback: resolveCallbackForRequest(req),
        categories: client.categories,
        commands: client.commands,
        BotConfig: BotConfig,
        BotFilters: BotFilters,
        SPOTIFY_MIXES: SPOTIFY_MIXES,
        YT_MIXES: YT_MIXES,
        BotEmojis: BotEmojis,
        stats,
        bannedUsers,
        balanceUsers,
        topBalanceUsers,
        recentGuildEvents,
        currentGuilds,
        guildActivity: guildActivity || [],
        topCommands: topCommands || [],
        kcDistribution: kcDistribution || [],
        casinoStats: casinoStats || [],
        performanceMetrics: performanceMetrics || {},
        auditEntries: await getAuditEntries({}, 50)
      });
    });

    router.post("/dev/action", checkDevAuth, async (req, res) => {
      const action = String(req.body.action || "").trim().toLowerCase();
      const targetId = String(req.body.targetId || "").trim();
      const reason = String(req.body.reason || "").trim() || "Sem motivo informado.";
      const duration = String(req.body.duration || "").trim() || undefined;
      const amount = parseWhole(req.body.amount);

      if (!targetId) {
        return res.redirect("/dev?error=" + encodeURIComponent("Informe um ID de usuario valido."));
      }

      try {
        if (action === "ban") {
          if (isDeveloper(targetId)) {
            return res.redirect("/dev?error=" + encodeURIComponent("Nao é permitido banir outro desenvolvedor."));
          }
          await applyBotBan({ client, targetId, executorId: req.user.id, reason, durationInput: duration });
          return res.redirect("/dev?success=" + encodeURIComponent(`Usuario ${targetId} banido do bot.`));
        }

        if (action === "unban") {
          await revokeBotBan({ client, targetId, executorId: req.user.id });
          return res.redirect("/dev?success=" + encodeURIComponent(`Usuario ${targetId} desbanido do bot.`));
        }

        if (!Number.isInteger(amount) || amount <= 0) {
          return res.redirect("/dev?error=" + encodeURIComponent("Informe uma quantia inteira maior que zero."));
        }

        if (action === "addkc") {
          await addKingCoins({ client, targetId, amount, executorId: req.user.id });
          return res.redirect("/dev?success=" + encodeURIComponent(`Adicionadas ${formatNumber(amount)} KC ao usuario ${targetId}.`));
        }

        if (action === "removekc") {
          const result = await removeKingCoins({ client, targetId, amount, executorId: req.user.id });
          if (!result.ok) {
            return res.redirect("/dev?error=" + encodeURIComponent("O usuario nao possui KC suficiente para essa remocao."));
          }
          return res.redirect("/dev?success=" + encodeURIComponent(`Removidas ${formatNumber(amount)} KC do usuario ${targetId}.`));
        }

        return res.redirect("/dev?error=" + encodeURIComponent("Acao de desenvolvedor invalida."));
      } catch (error) {
        console.error("[dev-panel] erro:", error);
        return res.redirect("/dev?error=" + encodeURIComponent("Falha ao executar a acao de desenvolvedor."));
      }
    });

    return router;
};
