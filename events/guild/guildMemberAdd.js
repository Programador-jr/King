const { sendWelcome } = require("../../handlers/welcome");

/** Devolve true quando o AutoMod expulsou a conta. */
async function checkNewAccount(client, member) {
  try {
    if (!client.automodHandler) return false;
    
    client.settings.ensure(member.guild.id, {
      automodEnabled: false,
      automodAntiNewAccountsEnabled: false,
      automodAntiNewAccountsMinDays: 1
    });
    
    const violation = await client.automodHandler.checkNewAccount(member);
    if (violation) {
      await client.automodHandler.logViolation(member.guild, violation, null, member);
      
      if (violation.action === "kick") {
        await member.kick(violation.reason).catch(() => {});
        console.log(`[AutoMod] Membro kickado por conta nova: ${member.user.tag} (${member.user.id})`);
        return true;
      }
    }
  } catch (e) {
    console.log("[guildMemberAdd-AutoMod] Erro:", e.message);
  }
  return false;
}

module.exports = async (client, member) => {
  if (await checkNewAccount(client, member)) return;
  await sendWelcome(client, member).catch((error) => {
    console.log("[guildMemberAdd-BoasVindas] Erro:", error.message);
  });
};
