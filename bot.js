require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
	Client,
	GatewayIntentBits,
	EmbedBuilder,
	ActivityType,
	ChannelType,
	Events,
	REST,
	Routes,
	SlashCommandBuilder,
	PermissionFlagsBits,
} = require('discord.js');
const {
	joinVoiceChannel,
	createAudioPlayer,
	createAudioResource,
	AudioPlayerStatus,
	StreamType,
} = require('@discordjs/voice');
const cron = require('node-cron');

const {
	TOKEN,
	CLIENT_ID,
	VOICE_CHANNEL_ID,
	GUILD_ID,
	TEXT_CHANNEL_ID,
	DING_COUNT,
	CHIME_FILE,
	CHIME_FILES,
	CHIME_VOLUME,
	BONUS_CHIME_CHANCE,
} = process.env;

// Relative paths are resolved inside the repo; absolute paths work too.
// CHIME_FILES is a comma-separated list: one is chosen at random each hour.
const availableChimes = (CHIME_FILES || '')
	.split(',')
	.map((file) => file.trim())
	.filter(Boolean)
	.map((file) => path.resolve(__dirname, file))
	.filter((file) => {
		if (fs.existsSync(file)) return true;
		console.warn(`Chime file not found, skipping: ${file}`);
		return false;
	});
const fallbackChime = path.resolve(__dirname, CHIME_FILE || 'bigben.mp3');

const getChime = () => availableChimes.length
	? availableChimes[Math.floor(Math.random() * availableChimes.length)]
	: fallbackChime;

// How many times the first chime plays each hour (defaults to 1).
const parsedDingCount = Number.parseInt(DING_COUNT, 10);
const dingCount = Number.isFinite(parsedDingCount)
	? Math.min(Math.max(parsedDingCount, 1), 24)
	: 1;

// Chance of playing a second, different chime after the first one finishes.
const parsedBonusChance = Number.parseFloat(BONUS_CHIME_CHANCE);
const bonusChance = Number.isFinite(parsedBonusChance)
	? Math.min(Math.max(parsedBonusChance, 0), 1)
	: 0.25;

// 1 = full volume, 0.5 = half volume, 2 = double volume.
const parsedVolume = Number.parseFloat(CHIME_VOLUME);
let chimeVolume = Number.isFinite(parsedVolume)
	? Math.min(Math.max(parsedVolume, 0), 2)
	: 1;

// Persist a setting from a slash command back into .env so it survives restarts.
const updateEnvValue = (key, value) => {
	const envPath = path.join(__dirname, '.env');
	let content = fs.readFileSync(envPath, 'utf8');
	const pattern = new RegExp(`^${key}=.*$`, 'm');
	content = pattern.test(content)
		? content.replace(pattern, `${key}=${value}`)
		: `${content.trimEnd()}\n${key}=${value}\n`;
	fs.writeFileSync(envPath, content);
	process.env[key] = String(value);
};

// GuildVoiceStates is required to see who is currently in a voice channel.
const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildVoiceStates,
	],
});

let guild, textChannel;
let voiceChannels = [];
let isPlaying = false;

// Keep the bot looking offline in Discord while it is connected and working.
const setPresence = (name, type, status) => {
	client.user.setPresence({
		activities: [{ name, type }],
		status,
	});
};

const adminPermissions = PermissionFlagsBits.ManageGuild;

const commands = [
	new SlashCommandBuilder()
		.setName('ring')
		.setDescription('Play a chime in the busiest voice channel right now')
		.setDefaultMemberPermissions(adminPermissions)
		.toJSON(),
	new SlashCommandBuilder()
		.setName('volume')
		.setDescription('Set the chime volume (0-200 percent)')
		.setDefaultMemberPermissions(adminPermissions)
		.addIntegerOption((option) => option
			.setName('percent')
			.setDescription('Volume percentage')
			.setRequired(true)
			.setMinValue(0)
			.setMaxValue(200))
		.toJSON(),
	new SlashCommandBuilder()
		.setName('status')
		.setDescription('Show the current bot settings')
		.setDefaultMemberPermissions(adminPermissions)
		.toJSON(),
	new SlashCommandBuilder()
		.setName('chimes')
		.setDescription('List the chimes in the random pool')
		.setDefaultMemberPermissions(adminPermissions)
		.toJSON(),
];

const registerCommands = async () => {
	const rest = new REST({ version: '10' }).setToken(TOKEN);
	await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
	console.log('Slash commands registered');
};

// When the bot comes online, resolve the guild and cache its voice channels.
// Setting VOICE_CHANNEL_ID restricts the bot to that single channel; leaving
// it empty lets the bot choose whichever channel has people in it at the hour.
client.once(Events.ClientReady, async () => {
	try {
		guild = await client.guilds.fetch(GUILD_ID);
		const channels = await guild.channels.fetch();

		if (VOICE_CHANNEL_ID) {
			const configured = channels.get(VOICE_CHANNEL_ID);
			if (!configured || configured.type !== ChannelType.GuildVoice) {
				throw new Error(`Voice channel ${VOICE_CHANNEL_ID} was not found or is not a voice channel`);
			}
			voiceChannels = [configured];
		} else {
			voiceChannels = [...channels.values()].filter(
				(channel) => channel && channel.type === ChannelType.GuildVoice,
			);
		}

		if (TEXT_CHANNEL_ID) {
			try {
				textChannel = await guild.channels.fetch(TEXT_CHANNEL_ID);
			} catch (error) {
				console.warn(`Could not access text channel ${TEXT_CHANNEL_ID}; chat messages are disabled.`);
			}
		}
	} catch (error) {
		console.error('Could not resolve the configured guild/channels:', error);
		process.exit(1);
	}

	console.log(`Big Ben Ready... watching ${voiceChannels.length} voice channel(s)`);
	setPresence('the hour', ActivityType.Watching, 'invisible');

	try {
		await registerCommands();
	} catch (error) {
		console.error('Could not register slash commands:', error);
	}

	// Only start the schedule once the channels have been resolved.
	task.start();
});

// Pick the voice channel with the most non-bot members in it right now.
// If every channel is empty, there is nothing to ring.
const pickVoiceChannel = () => {
	return voiceChannels
		.filter((channel) => channel.members.filter((member) => !member.user.bot).size > 0)
		.sort((a, b) => b.members.size - a.members.size)[0] || null;
};

// Join the chosen channel, play the chime once, then roll for a rare second
// (different) chime.
const playBigBen = async () => {
	const voiceChannel = pickVoiceChannel();
	if (!voiceChannel || isPlaying) return false;
	isPlaying = true;

	const chime = getChime();
	console.log(`Big Ben: ringing in "${voiceChannel.name}" (${voiceChannel.members.size} member(s))`);
	console.log(`  chime: ${path.basename(chime)}`);
	setPresence('the big bell', ActivityType.Playing, 'invisible');

	try {
		const connection = joinVoiceChannel({
			channelId: voiceChannel.id,
			guildId: guild.id,
			adapterCreator: voiceChannel.guild.voiceAdapterCreator,
			selfDeaf: false,
		});
		const player = createAudioPlayer();
		connection.subscribe(player);

		let count = 0;
		let bonusRolled = false;

		const playChime = (file, label) => {
			console.log(`  ${label} (volume ${Math.round(chimeVolume * 100)}%)`);
			const resource = createAudioResource(file, {
				inputType: StreamType.Arbitrary,
				inlineVolume: true,
			});
			resource.volume.setVolume(chimeVolume);
			player.play(resource);
		};

		const finish = () => {
			connection.destroy();
			setPresence('the hour', ActivityType.Watching, 'invisible');
			isPlaying = false;
		};

		player.on(AudioPlayerStatus.Idle, () => {
			if (count < dingCount) {
				count += 1;
				playChime(chime, `ding ${count}/${dingCount}`);
				return;
			}
			if (!bonusRolled) {
				bonusRolled = true;
				if (Math.random() < bonusChance && availableChimes.length > 1) {
					const others = availableChimes.filter((candidate) => candidate !== chime);
					if (others.length > 0) {
						const bonus = others[Math.floor(Math.random() * others.length)];
						console.log(`  bonus chime (${Math.round(bonusChance * 100)}% chance): ${path.basename(bonus)}`);
						playChime(bonus, 'bonus chime');
						return;
					}
				}
			}
			finish();
		});
		player.on('error', (error) => {
			console.error('Audio player error:', error);
			finish();
		});

		count = 1;
		playChime(chime, `ding 1/${dingCount}`);
	} catch (error) {
		console.error('Could not play Big Ben:', error);
		setPresence('the hour', ActivityType.Watching, 'invisible');
		isPlaying = false;
		return false;
	}
	return true;
};

const respond = (interaction, content) => (interaction.replied || interaction.deferred
	? interaction.followUp({ content, ephemeral: true })
	: interaction.reply({ content, ephemeral: true }));

client.on(Events.InteractionCreate, async (interaction) => {
	if (!interaction.isChatInputCommand()) return;

	if (!interaction.memberPermissions?.has(adminPermissions)) {
		return interaction.reply({ content: 'Only server admins can use these commands.', ephemeral: true });
	}

	try {
		switch (interaction.commandName) {
			case 'ring': {
				const ringing = playBigBen();
				await respond(interaction, ringing
					? 'Ringing now!'
					: 'Nobody is in a voice channel, or the bot is already ringing.');
				break;
			}
			case 'volume': {
				const percent = interaction.options.getInteger('percent');
				chimeVolume = Math.min(Math.max(percent / 100, 0), 2);
				updateEnvValue('CHIME_VOLUME', chimeVolume);
				await respond(interaction, `Chime volume set to ${Math.round(chimeVolume * 100)}%.`);
				break;
			}
			case 'status': {
				const chimeNames = availableChimes.length
					? availableChimes.map((file) => path.basename(file))
					: [path.basename(fallbackChime)];
				await respond(interaction, [
					'**Birthe bot status**',
					`Volume: ${Math.round(chimeVolume * 100)}%`,
					`Main plays: ${dingCount}`,
					`Bonus chime chance: ${Math.round(bonusChance * 100)}%`,
					`Chimes: ${chimeNames.length}`,
					`Voice mode: ${VOICE_CHANNEL_ID ? 'fixed channel' : 'busiest occupied channel'}`,
					`Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
				].join('\n'));
				break;
			}
			case 'chimes': {
				const names = availableChimes.length
					? availableChimes.map((file) => path.basename(file))
					: [path.basename(fallbackChime)];
				await respond(interaction, `**Chimes (${names.length})**\n${names.join(', ')}`);
				break;
			}
			default:
				await respond(interaction, 'Unknown command.');
		}
	} catch (error) {
		console.error('Slash command error:', error);
		await respond(interaction, 'Something went wrong running that command.').catch(() => {});
	}
});

// node-cron uses the machine's local timezone, as the original bot did.
// createTask leaves the job stopped until the ready handler starts it.
const task = cron.createTask('0 0 */1 * * *', async () => {
	if (!guild) return;

	const { hour, amPm, timezoneOffsetString } = getTimeInfo();

	if (textChannel) {
		const messageEmbed = new EmbedBuilder()
			.setColor('#FFD700')
			.setTitle(`The time is now ${hour}:00 ${amPm} GMT${timezoneOffsetString}`);

		try {
			await textChannel.send({ embeds: [messageEmbed] });
		} catch (error) {
			console.error('Could not send the time message:', error);
		}
	}

	await playBigBen();
});

// Return the 12-hour clock value, AM/PM and the machine's GMT offset.
const getTimeInfo = () => {
	const time = new Date();
	let hour = time.getHours() >= 12 ? time.getHours() - 12 : time.getHours();
	hour = hour === 0 ? 12 : hour;
	const amPm = time.getHours() >= 12 ? 'PM' : 'AM';

	// getTimezoneOffset() is in minutes and is inverted (UTC+2 returns -120).
	const gmtOffset = -time.getTimezoneOffset() / 60;
	const timezoneOffsetString = `${gmtOffset >= 0 ? '+' : '-'}${Math.abs(gmtOffset)}`;

	return { hour, amPm, timezoneOffsetString };
};

// Local test hooks (do not affect the hourly schedule):
//   systemctl --user kill -s SIGUSR2 birger-bot.service  -> log voice channel occupancy
//   systemctl --user kill -s SIGUSR1 birger-bot.service  -> ring the bell immediately
process.on('SIGUSR1', () => {
	console.log('Test trigger received');
	playBigBen();
});

process.on('SIGUSR2', () => {
	const occupied = voiceChannels.filter(
		(channel) => channel.members.filter((member) => !member.user.bot).size > 0,
	);
	console.log(`Voice channel occupancy: ${occupied.length} occupied of ${voiceChannels.length}`);
	for (const channel of occupied) {
		console.log(`  ${channel.name}: ${channel.members.filter((member) => !member.user.bot).size}`);
	}
});

client.login(TOKEN);
