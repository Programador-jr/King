const { readdirSync, lstatSync, existsSync } = require("fs");
const { SlashCommandBuilder } = require('@discordjs/builders');
const config = require("../botconfig/config.json");
const dirSetup = [{
			"Folder": "Info", "CmdName": "info",
			"CmdDescription": "Informacoes sobre o bot e os comandos"
	},{
			"Folder": "Configuracoes", "CmdName": "configuracoes",
			"CmdDescription": "Configuracoes do bot neste servidor"
	},{
			"Folder": "Diversao", "CmdName": "diversao",
			"CmdDescription": "Comandos de diversao"
	},{
			"Folder": "Jogos", "CmdName": "jogos",
			"CmdDescription": "Jogos rapidos no chat"
	},{
			"Folder": "Ticket", "CmdName": "ticket",
			"CmdDescription": "Atendimento por tickets"
	},{
			"Folder": "Music", "CmdName": "music",
			"CmdDescription": "Playing/Queuing Music"
	},{
			"Folder": "Playlist", "CmdName": "playlist",
			"CmdDescription": "Playlists salvas suas e do servidor"
	},{
			"Folder": "Queue", "CmdName": "queue",
			"CmdDescription": "Queue Commands"
	},{
			"Folder": "Song", "CmdName": "song",
			"CmdDescription": "Song specific Commands"
	},{     
		"Folder": "Filter", "CmdName": "filter",
		"CmdDescription": "Add Filters to your Music"
	},{
		"Folder": "Utilidade", "CmdName": "utilidade",
		"CmdDescription": "Comandos de utilidade do bot"
},{
			"Folder": "Moderation", "CmdName": "moderacao",
			"CmdDescription": "Comandos de moderacao"
	},{
		"Folder": "Economia", "CmdName": "economia",
		"CmdDescription": "Comandos de economia do bot"
	},{
		"Folder": "Cassino", "CmdName": "cassino",
		"CmdDescription": "Jogos de cassino do bot"
	},{
		"Folder": "Dev", "CmdName": "dev",
		"CmdDescription": "Comandos internos de desenvolvedor"
	}];
/**
 * Comandos mais usados, também sem o grupo: /play em vez de /music play.
 * O nome não pode repetir o de um grupo, por isso a fila é /fila e não /queue.
 */
const SHORTCUTS = {
	play: ["music", "play"],
	skip: ["music", "skip"],
	stop: ["music", "stop"],
	fila: ["queue", "list"],
	adivinhe: ["jogos", "adivinhe"],
	daily: ["economia", "daily"],
	missoes: ["economia", "missoes"],
	perfil: ["economia", "perfil"],
	ranking: ["economia", "ranking"],
	loja: ["economia", "loja"],
	votar: ["utilidade", "votar"],
	help: ["info", "help"],
};

/** Um subcomando e um comando de chat têm o mesmo formato (type 1), então basta trocar o nome. */
function addShortcuts(client, allCommands) {
	client.slashShortcuts = new Map();
	for (const [name, [group, subName]] of Object.entries(SHORTCUTS)) {
		const subcommand = allCommands.find((entry) => entry.name === group)?.options.find((option) => option.name === subName);
		if (!subcommand) continue;
		allCommands.push({ ...subcommand, name });
		client.slashShortcuts.set(name, { group, command: client.slashCommands.get(group + subName) });
	}
}

module.exports = (client) => {
    try {
		if (!existsSync("./slashCommands/")) {
			console.log("[slashCommands] Pasta ./slashCommands nao encontrada. Ignorando carregamento.");
			return;
		}
		let allCommands = [];
        readdirSync("./slashCommands/").forEach((dir) => {
			if(lstatSync(`./slashCommands/${dir}`).isDirectory()) {
				let slashCommands = [];
				try {
					slashCommands = readdirSync(`./slashCommands/${dir}/`).filter((file) => file.endsWith(".js"));
				} catch (readError) {
					console.log(`[slashCommands] Pasta ./slashCommands/${dir} inacessivel. Ignorando carregamento desse grupo.`);
					console.log(String(readError.message || readError).grey);
					return;
				}
				const groupName = dir;
				const cmdSetup = dirSetup.find(d=>d.Folder == dir);
				//If its a valid cmdsetup
				if(cmdSetup && cmdSetup.Folder) {
					//Set the SubCommand as a Slash Builder
					const subCommand = new SlashCommandBuilder().setName(String(cmdSetup.CmdName).replace(/\s+/g, '_').toLowerCase()).setDescription(String(cmdSetup.CmdDescription));
					//Now for each file in that subcommand, add a command!
					for (let file of slashCommands) {
						let pull = require(`../slashCommands/${dir}/${file}`);
						if (pull.name && pull.description) {
							subCommand
							.addSubcommand((subcommand) => {
								subcommand.setName(String(pull.name).toLowerCase()).setDescription(pull.description)
								if(pull.options && pull.options.length > 0){
									for(const option of pull.options){
										if(option.User && option.User.name && option.User.description){
											subcommand.addUserOption((op) =>
												op.setName(String(option.User.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.User.description).setRequired(option.User.required)
											)
										} else if(option.Integer && option.Integer.name && option.Integer.description){
											subcommand.addIntegerOption((op) =>
												op.setName(String(option.Integer.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Integer.description).setRequired(option.Integer.required)
											)
										} else if(option.String && option.String.name && option.String.description){
											subcommand.addStringOption((op) =>
												op.setName(String(option.String.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.String.description).setRequired(option.String.required)
											)
										} else if(option.Channel && option.Channel.name && option.Channel.description){
											subcommand.addChannelOption((op) =>
												op.setName(String(option.Channel.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Channel.description).setRequired(option.Channel.required)
											)
										} else if(option.Role && option.Role.name && option.Role.description){
											subcommand.addRoleOption((op) =>
												op.setName(String(option.Role.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Role.description).setRequired(option.Role.required)
											)
										} else if(option.StringChoices && option.StringChoices.name && option.StringChoices.description && option.StringChoices.choices && option.StringChoices.choices.length > 0){
											const stringChoices = option.StringChoices.choices.map((c) => ({
												name: String(c[0]).replace(/\s+/g, "_").toLowerCase(),
												value: String(c[1])
											}));
											subcommand.addStringOption((op) =>
												op.setName(String(option.StringChoices.name).replace(/\s+/g, '_').toLowerCase())
													.setDescription(option.StringChoices.description)
													.setRequired(option.StringChoices.required)
													.addChoices(...stringChoices),
											)
										} else if(option.IntChoices && option.IntChoices.name && option.IntChoices.description && option.IntChoices.choices && option.IntChoices.choices.length > 0){
											const intChoices = option.IntChoices.choices.map((c) => ({
												name: String(c[0]).replace(/\s+/g, "_").toLowerCase(),
												value: parseInt(c[1])
											}));
											subcommand.addIntegerOption((op) =>
												op.setName(String(option.IntChoices.name).replace(/\s+/g, '_').toLowerCase())
													.setDescription(option.IntChoices.description)
													.setRequired(option.IntChoices.required)
													.addChoices(...intChoices),
											)
										} else {
											console.log(`A Option is missing the Name or/and the Description of ${pull.name}`)
										}
									}
								}
								return subcommand;
							})
							client.slashCommands.set(String(cmdSetup.CmdName).replace(/\s+/g, '_').toLowerCase() + pull.name, pull)
						} else {
							console.log(file, `error -> missing a help.name, or help.name is not a string.`.brightRed);
							continue;
						}
					}
					//add the subcommand to the array
					allCommands.push(subCommand.toJSON());
				} 
				else {
					return console.log(`The Subcommand-Folder ${dir} is not in the dirSetup Configuration!`);
				}
			} else {
				let pull = require(`../slashCommands/${dir}`);
				if (pull.name && pull.description) {
					let Command = new SlashCommandBuilder().setName(String(pull.name).toLowerCase()).setDescription(pull.description);
						if(pull.options && pull.options.length > 0){
							for(const option of pull.options){
								if(option.User && option.User.name && option.User.description){
									Command.addUserOption((op) =>
										op.setName(String(option.User.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.User.description).setRequired(option.User.required)
									)
								} else if(option.Integer && option.Integer.name && option.Integer.description){
									Command.addIntegerOption((op) =>
										op.setName(String(option.Integer.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Integer.description).setRequired(option.Integer.required)
									)
								} else if(option.String && option.String.name && option.String.description){
									Command.addStringOption((op) =>
										op.setName(String(option.String.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.String.description).setRequired(option.String.required)
									)
								} else if(option.Channel && option.Channel.name && option.Channel.description){
									Command.addChannelOption((op) =>
										op.setName(String(option.Channel.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Channel.description).setRequired(option.Channel.required)
									)
								} else if(option.Role && option.Role.name && option.Role.description){
									Command.addRoleOption((op) =>
										op.setName(String(option.Role.name).replace(/\s+/g, '_').toLowerCase()).setDescription(option.Role.description).setRequired(option.Role.required)
									)
								} else if(option.StringChoices && option.StringChoices.name && option.StringChoices.description && option.StringChoices.choices && option.StringChoices.choices.length > 0){
									const stringChoices = option.StringChoices.choices.map((c) => ({
										name: String(c[0]).replace(/\s+/g, "_").toLowerCase(),
										value: String(c[1])
									}));
									Command.addStringOption((op) =>
										op.setName(String(option.StringChoices.name).replace(/\s+/g, '_').toLowerCase())
											.setDescription(option.StringChoices.description)
											.setRequired(option.StringChoices.required)
											.addChoices(...stringChoices),
									)
								} else if(option.IntChoices && option.IntChoices.name && option.IntChoices.description && option.IntChoices.choices && option.IntChoices.choices.length > 0){
									const intChoices = option.IntChoices.choices.map((c) => ({
										name: String(c[0]).replace(/\s+/g, "_").toLowerCase(),
										value: parseInt(c[1])
									}));
									Command.addIntegerOption((op) =>
										op.setName(String(option.IntChoices.name).replace(/\s+/g, '_').toLowerCase())
											.setDescription(option.IntChoices.description)
											.setRequired(option.IntChoices.required)
											.addChoices(...intChoices),
									)
								} else {
									console.log(`A Option is missing the Name or/and the Description of ${pull.name}`)
								}
							}
						}
						allCommands.push(Command.toJSON());
						client.slashCommands.set("normal" + pull.name, pull)
				} 
				else {
					console.log(dir, `error -> missing a help.name, or help.name is not a string.`.brightRed);
				}
			}
        });
        
		addShortcuts(client, allCommands);
		client.publishedCommands = allCommands;

		//Once the Bot is ready, add all Slas Commands to each guild
		client.on("clientReady", () => {
			if(config.loadSlashsGlobal){
				client.application.commands.set(allCommands)
				.then(slashCommandsData => {
					client.slashCommandsData = slashCommandsData;
					console.log(`${slashCommandsData.size} slashCommands ${`(With ${slashCommandsData.map(d => d.options).flat().length} Subcommands)`.green} Loaded for all: ${`All possible Guilds`.underline}`.brightGreen); 
					console.log(`Because u are Using Global Settings, it can take up to 1 hour until the Commands are changed!`.bold.yellow)
				}).catch((error) => {
					console.error("[slashCommands] Falha ao publicar comandos globais:", error);
				});
			} else {
				client.guilds.cache.map(g => g).forEach(async (guild) => {
					try{
						guild.commands.set(allCommands)
						.then(slashCommandsData => {
							client.slashCommandsData = slashCommandsData;
							console.log(`${slashCommandsData.size} slashCommands ${`(With ${slashCommandsData.map(d => d.options).flat().length} Subcommands)`.green} Loaded for: ${`${guild.name}`.underline}`.brightGreen); 
						}).catch((error) => {
							console.error(`[slashCommands] Falha ao publicar comandos para ${guild.name} (${guild.id}):`, error);
						});
					}catch (e){
						console.log(String(e).grey)
					}
				});
			}
		})
		//DISABLE WHEN USING GLOBAL!
		client.on("guildCreate", async (guild) => {
			try{
				if(!config.loadSlashsGlobal){
					guild.commands.set(allCommands)
						.then(slashCommandsData => {
							console.log(`${slashCommandsData.size} slashCommands ${`(With ${slashCommandsData.map(d => d.options).flat().length} Subcommands)`.green} Loaded for: ${`${guild.name}`.underline}`.brightGreen); 
						}).catch((error) => {
							console.error(`[slashCommands] Falha ao publicar comandos para o novo servidor ${guild.name} (${guild.id}):`, error);
						});
				}
			}catch (e){
				console.log(String(e).grey)
			}
		})
		
    } catch (e) {
        console.log(String(e.stack).bgRed)
    }
};
