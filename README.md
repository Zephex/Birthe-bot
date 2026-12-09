# **Birthe bot**

![Birthe](birthe.webp)

A Big Ben-style Discord bot (fork of the original by @aaronr5).

# **About**
Created this bot in about 45 minutes to make a funny tik tok. With that being said don't expect a feature rich bot, it is bare bones and minimal to get the job I needed done in order to make people laugh on tiktok. As of right now I'm not sure if I have plans to add any features/capabilities to this bot. Feel free to use it as is or fork it and make changes/add features. Enjoy!

> **Note:** This fork has been updated from the original discord.js v12 code to discord.js v14 + `@discordjs/voice` so that it runs on current Node.js and the current Discord API.

### Things to note
- This bot is only setup currently to run in one server and that is whatever server you define. You could extend it to work in multiple guilds if you wanted.
- Want a different sound? Put an audio file in the repo and set `CHIME_FILE` in `.env` to its filename (or use an absolute path). Any format ffmpeg can decode works — mp3, wav, ogg, flac, etc. `CHIME_VOLUME` controls loudness (`1` = full, `0.5` = half, `2` = double).
- For variety, set `CHIME_FILES` to a comma-separated list of files; one is picked at random each hour (this overrides `CHIME_FILE`). Missing files are skipped with a warning.
- The bot keeps its presence set to `invisible`, so it appears offline in Discord while it is still connected and ringing.
- By default the bot joins whichever voice channel has the most people in it when the bell rings (ignoring bot-only channels). Set `VOICE_CHANNEL_ID` in `.env` to restrict it to one specific channel instead. A Discord bot can only be in one voice channel at a time.
- You could extend this bot to dynamically check the channels and join whatever channel has members in it. Note though a discord bot client can only connect to ONE voice channel at a time and cannot be in multiple.
- You could do any number of different things with this bot if you have the time and creativity. But as mentioned this was a simple bot I wanted to make quickly for a tik tok and can't make any promises that I personally will develop this bot any further than it's current state.
- **This bot is programmed to run in the timezone of the machine it is running on.** (this could be changed relatively easily but this satisfied my needs of the bot.)
# **Usage Instructions**

## **Prerequisites**

- ### [Node.JS](https://nodejs.org/en/) 18.0.0 or higher.
- ### You will need basic knowledge of node.js and how to navigate via cmd prompt or terminal.
- ### Setup a discord bot account and get your bot token. Instructions on this can be found [here](https://discordjs.guide/preparations/setting-up-a-bot-application.html#keeping-your-token-safe).
- ### Invite the bot to your server with the `bot` and `connect`/`speak` scopes, and grant it permissions to join and speak in the configured voice channel (and to send messages if you use `TEXT_CHANNEL_ID`).

## **Instructions**
- ## **Step 1**: `git-clone` or download the project from this repo to your machine. CD into the project dir and run `npm install` to install dependencies.
- ## **Step 2**: In the project directory rename `.env.example` to just `.env`. Open the file with a text editor and replace the placeholder TOKEN, GUILD_ID, VOICE_CHANNEL_ID, TEXT_CHANNEL_ID(text channel is optional) with your own and save. See [this link](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID-) to learn how to get these id's. `DING_COUNT` controls how many times the main chime plays each hour (default 1). Afterwards, `BONUS_CHIME_CHANCE` gives a chance (`0.25` = 25%) of playing a second, different chime.
- ## **Step 3**: Start the bot by navigating in CMD prompt or terminal into the project dir and running `npm start` (or `node bot.js`), or using a process manager like [PM2](https://www.npmjs.com/package/pm2)

# Running 24/7 with systemd

The included [`birger-bot.service`](birger-bot.service) runs the bot as a systemd **user** service and restarts it automatically if it crashes or the machine reboots.

1. Clone the repo to `~/birger-bot` and run `npm ci` there.
2. Create `~/birger-bot/.env` from `.env.example` with your real token and IDs.
3. Install and start the service:

   ```sh
   mkdir -p ~/.config/systemd/user
   cp ~/birger-bot/birger-bot.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now birger-bot.service
   ```

4. Check it and follow logs (the service appends to `~/birger-bot/bot.log`):

   ```sh
   systemctl --user status birger-bot.service
   tail -f ~/birger-bot/bot.log
   ```

On a headless server, enable lingering once so the service survives logout: `loginctl enable-linger "$USER"`.

# Slash commands

The bot registers four guild commands, available to members with **Manage Server** permission:

- `/ring` — play a chime in the busiest occupied voice channel right now
- `/volume <percent>` — set volume from 0 to 200 percent (saved to `.env`)
- `/status` — show current settings
- `/chimes` — list the chimes in the random pool

If the commands don't appear in Discord, re-authorize the bot with the `applications.commands` scope:

<https://discord.com/oauth2/authorize?client_id=1576857137324236810&permissions=3230720&scope=bot%20applications.commands>

# Testing

With the service running, these local signals let you verify the bot without waiting for the hour:

```sh
systemctl --user kill -s SIGUSR2 birger-bot.service  # log which voice channels are occupied
systemctl --user kill -s SIGUSR1 birger-bot.service  # ring the bell immediately
tail -f ~/birger-bot/bot.log
```

# Tutorial Video

[![](https://res.cloudinary.com/marcomontalbano/image/upload/v1625043402/video_to_markdown/images/youtube--ObtVxV3g4aE-c05b58ac6eb4c4700831b2b3070cd403.jpg)](https://www.youtube.com/watch?v=ObtVxV3g4aE "Install Video")
