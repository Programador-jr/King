const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const BotMetrics = require("../../databases/botMetrics");
const { articles: docsArticles, categories: docsCategories } = require("../docsContent");
const { createStatusProvider, formatUptime } = require("../status");
const { getBotData } = require("../viewData");

/** Paginas abertas a qualquer visitante: inicio, documentacao, status, termos e comandos. */
module.exports = ({ client, websiteInfo, resolveCallbackForRequest }) => {
    const router = express.Router();

    const getPublicCommands = () => client.commands.filter((cmd) => String(cmd.category || "").toLowerCase() !== "dev");
    const getPublicCategories = () => client.categories.filter((category) => String(category || "").toLowerCase() !== "dev");

    //When the website is loaded on the main page, render the main page + with those variables
    router.get("/", (req, res) => {
        res.render("index", {
          req: req,
          user: req.isAuthenticated() ? req.user : null,
          //guild: client.guilds.cache.get(req.params.guildID),
          bot: getBotData(client),
          topggVoteUrl: "https://top.gg/discord/servers/821126636597288960/vote",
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
          ytMixesTotal: Object.keys(YT_MIXES || {}).length,
        });
    })

    const docsSearchEntries = docsArticles.map((article) => ({
      ...article,
      searchText: [article.title, article.category, article.summary, ...article.sections.flatMap((section) => [section.title, ...(section.paragraphs || []), ...(section.commands || [])])].join(" ").toLocaleLowerCase("pt-BR"),
    }));
    const renderDocs = (req, res, { doc = null, notFound = false, status = 200 } = {}) => {
      res.status(status).render("docs", {
        req,
        user: req.isAuthenticated() ? req.user : null,
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo,
        callback: resolveCallbackForRequest(req),
        docs: docsSearchEntries,
        categories: docsCategories,
        doc,
        notFound,
      });
    };

    router.get("/docs", (req, res) => renderDocs(req, res));
    router.get("/docs/:slug", (req, res) => {
      const doc = docsSearchEntries.find((article) => article.slug === req.params.slug);
      if (!doc) return renderDocs(req, res, { notFound: true, status: 404 });
      return renderDocs(req, res, { doc });
    });

    const getStatus = createStatusProvider({ client, BotMetrics });
    router.get("/status", async (req, res) => {
      res.render("status", {
        req,
        user: req.isAuthenticated() ? req.user : null,
        bot: getBotData(client),
        status: await getStatus(),
        formatUptime,
      });
    });
    router.get("/api/status", async (_req, res) => res.json(await getStatus()));

    router.get("/termos", (req, res) => {
      res.render("termos", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
      });
    })

    router.get("/privacidade", (req, res) => {
      res.render("privacidade", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
      });
    })

    // When the commands page is loaded, render it with those settings
    router.get("/commands", (req, res) => {
      res.render("commands", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        //guild: client.guilds.cache.get(req.params.guildID),
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
        callback: resolveCallbackForRequest(req),
        categories: getPublicCategories(),
        commands: getPublicCommands(),
        BotConfig: BotConfig,
        BotFilters: BotFilters,
          SPOTIFY_MIXES: SPOTIFY_MIXES,
          YT_MIXES: YT_MIXES,
        BotEmojis: BotEmojis,
      })
    })

    return router;
};
