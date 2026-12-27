const express = require("express");
const { EmbedBuilder: MessageEmbed } = require("discord.js");
const { createTopggWebhook } = require("../topggWebhook");

/** Webhook de votos do Top.gg. */
module.exports = ({ client, dashboardSecurity }) => {
    const router = express.Router();

    /**
     * @TOP.GG WEBHOOK
     */
    const { handleVote, sendVoteLog } = require("../../handlers/voteReward");
    const { scheduleReminder } = require("../../handlers/voteReminder");

    const topggWebhookAuth = process.env.TOPGG_WEBHOOK_AUTH;
    if (topggWebhookAuth) {
      const notifyVoter = async (result) => {
        const discordUser = await client.users.fetch(result.userId).catch(() => null);
        if (!discordUser) return;
        const dmEmbed = new MessageEmbed()
          .setImage("https://cdn.shardcloud.app/4d7d8031-4b99-4759-afbc-1e01575b29d6/Happy_So_Excited.gif")
          .setColor(0x00BFFF)
          .setTitle("Obrigado por votar! <a:1220364218398806106:1499561912051171449>")
          .setDescription(`Você recebeu <:king_coin:1585152397959888976> **${result.reward}** King Coins como recompensa!\n\nObrigado pelo seu apoio!`)
          .setFooter({ text: "King Bot" });
        await discordUser.send({ embeds: [dmEmbed] }).catch((dmError) => {
          console.log(`[TopGG] Erro ao enviar DM para ${result.userId}: ${dmError.message}`);
        });
      };

      router.post("/webhooks/topgg", express.raw({ type: () => true, limit: dashboardSecurity.bodyLimit }), createTopggWebhook({
        secret: topggWebhookAuth,
        saveVote: handleVote,
        afterVote: async (result) => {
          if (!result.success) return;
          await scheduleReminder(result.userId).catch((error) => console.error("[Lembrete] Falha ao agendar:", error?.message || error));
          await sendVoteLog(client, result);
          await notifyVoter(result);
        },
      }));
      console.log("[TopGG] Webhook configurado em /webhooks/topgg");
      if (!topggWebhookAuth.startsWith("whs_")) {
        console.log("[TopGG] TOPGG_WEBHOOK_AUTH não começa com whs_: só o webhook antigo (v0) do Top.gg vai funcionar.");
      }
    } else {
      console.log("[TopGG] WEBHOOK DESATIVADO: TOPGG_WEBHOOK_AUTH não configurado no .env");
    }

    return router;
};
