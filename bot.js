require('dotenv').config();
const path = require('path');
const {
	Client,
	GatewayIntentBits,
	EmbedBuilder,
	ActivityType,
	Events,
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
	VOICE_CHANNEL_ID,
	GUILD_ID,
	TEXT_CHANNEL_ID,
	MATCH_DINGS_WITH_HOUR,
} = process.env;

// GuildVoiceStates is required to read the members of a voice channel.
const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildVoiceStates,
	],
});

let guild, voiceChannel, textChannel;
let isPlaying = false;

const matchDingsWithHour = MATCH_DINGS_WITH_HOUR === 'true';

const setPresence = (name, type, status) => {
	client.user.setPresence({
		activities: [{ name, type }],
		status,
	});
};

// When the bot comes online, check that the guild and channels are valid.
// If they are not found the program exits rather than running a broken cron job.
client.once(Events.ClientReady, async () => {
	try {
		guild = await client.guilds.fetch(GUILD_ID);
		voiceChannel = await guild.channels.fetch(VOICE_CHANNEL_ID);
		if (!voiceChannel || !voiceChannel.isVoiceBased()) {
			throw new Error(`Voice channel ${VOICE_CHANNEL_ID} was not found or is not a voice channel`);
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

	console.log('Big Ben Ready...');
	setPresence('the hour', ActivityType.Watching, 'idle');

	// Only start the schedule once the channels have been resolved.
	task.start();
});

// Play the bell once, then keep ringing until the count matches the hour
// (if MATCH_DINGS_WITH_HOUR is enabled).
const playBigBen = async (hour) => {
	// Nothing to do if nobody is sitting in the configured voice channel.
	if (voiceChannel.members.size < 1 || isPlaying) return;
	isPlaying = true;

	setPresence('the big bell', ActivityType.Playing, 'online');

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
		const playDing = () => {
			count += 1;
			const resource = createAudioResource(path.join(__dirname, 'bigben.mp3'), {
				inputType: StreamType.Arbitrary,
			});
			player.play(resource);
		};

		const finish = () => {
			connection.destroy();
			setPresence('the hour', ActivityType.Watching, 'idle');
			isPlaying = false;
		};

		player.on(AudioPlayerStatus.Idle, () => {
			if (matchDingsWithHour && count < hour) {
				playDing();
			} else {
				finish();
			}
		});
		player.on('error', (error) => {
			console.error('Audio player error:', error);
			finish();
		});

		playDing();
	} catch (error) {
		console.error('Could not play Big Ben:', error);
		setPresence('the hour', ActivityType.Watching, 'idle');
		isPlaying = false;
	}
};

// node-cron uses the machine's local timezone, as the original bot did.
// createTask leaves the job stopped until the ready handler starts it.
const task = cron.createTask('0 0 */1 * * *', async () => {
	if (!voiceChannel) return;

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

	await playBigBen(hour);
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

client.login(TOKEN);
