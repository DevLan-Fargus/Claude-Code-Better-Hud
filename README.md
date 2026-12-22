# Claude Code Better HUD

**English** · [Français](README.fr.md)

A band above Claude Code's prompt that shows where you stand: your usage limits, your tasks and your background work.

- **Know before you hit a limit.** At your current pace, the band works out when a limit will reach 100% and warns you if that comes before its reset: `⚠ 1h20`.
- **Hear when Claude needs you.** A short sonar ping plays when Claude waits for a permission, an answer or a plan approval. It stays quiet at the end of ordinary replies.
- **See and stop background work.** Each subagent, command and monitor has its own line with its running time and a **■** to stop it.

![The Better HUD band in the desktop app: tasks, background work, and the 5-hour and weekly limits](docs/band.png)

*Illustration with sample data.*

## Install

You need Claude Code with mods enabled. The band shows in the **terminal** and in the **desktop app's Code tab**. The VS Code extension does not draw it. There is nothing else to install.

In a Claude Code terminal session:

```
/plugin install better-hud --marketplace DevLan-Fargus/Claude-Code-Better-Hud
```

Answer `y` to add the marketplace, then choose the scope (just you, or the project). From a shell:

```
claude plugin install better-hud --marketplace DevLan-Fargus/Claude-Code-Better-Hud
```

In the desktop app, where `/plugin` does not work: click **+** beside the prompt, then **Plugins**, **Add marketplace** with `DevLan-Fargus/Claude-Code-Better-Hud`, then **Add plugin**.

## What it shows

Some options are off by default. Turn them on from the **⚙** at the end of the band.

### Limits

- **5h** and **Week**: the share used of the 5-hour and weekly limits, with a colored bar. From 80% the percentage turns orange, and from 90% red. Click **5h ▸** or **Week ▸** for the details: share used, time elapsed, exact reset time and forecast.
- **Forecast**: at the pace kept since the period began, ⚠ and the time left if the limit will reach 100% before its reset. Otherwise nothing shows, and the details say where you will be at the reset (`62% at the reset: on track`).
- **Reset**: the time left before each limit resets (`↻ 45m`, `↻ 4h`, `↻ 2d`).
- **Spend cap**: the share used of your spend cap, when your account goes through a gateway that sets one.
- **Alerts**: a notification when a limit passes 80% and 90%, when it resets, and the first time the forecast says 100% before the reset (from 25% used).
- **Pace** (off by default): the share of the period gone by, less the share of the limit used. Positive, you have room to spare. Negative, you are spending faster than time passes.
- **Curve** (off by default): a small curve of the 5-hour limit over the last 5 hours.

### Tasks and background work

- **Tasks**: the progress of the current task list, one task per line: ✓ done, ▸ in progress, ○ to come.
- **Background**: subagents, Bash and PowerShell commands, monitors and workflows, each with its running time. Click a subagent to open its conversation, or **■** to stop an item.
- **Job done**: a notification when background work of a minute or more ends (`Done: Run the tests (12m)`).
- **In use**: for 15 seconds, the skill, plugin agent or connector just used, or the tools just loaded.
- **Errors**: a failed tool, for 15 seconds, with the start of its message. A line also says when a permission dialog is waiting. It leaves when you refuse or, if you allow, when the action ends, because Claude Code does not tell mods when you click.

### Session (off by default)

- **Cost**: the session's cost and how full the context window is (`78k/200k`). Click **S ▸** to see what fills it, by category.
- **Today**: what all of today's sessions have cost.
- **Model**: the conversation's model and effort.
- **Timer**: the running turn's time, then the last turn's time, tokens and cache share.

### Notifications and sound

- **Notifications** stack just above the band, four at most. Each stays 20 seconds. In the desktop app they slide in and fade out.
- **Waiting sound**: a sonar ping 3 seconds after Claude asks for a permission, an answer, a plan approval or details for a connector. It stays quiet if you have already answered the question. On Windows it works in the desktop app and in the terminal. On Linux, in a terminal, it plays nothing.

## Settings

Click **⚙** at the end of the band. A choice applies at once and is kept from one session to the next.

| Group | Options |
| --- | --- |
| Limits | 5h · Week · Spend cap · Alerts |
| Details | Bars · Pace · Reset · Curve · Forecast |
| Session | Cost · Today · Model · Timer |
| Activity | Tasks · Full text · In use · Errors · Job done |
| Appearance | Style · Theme colors · Waiting sound · Language |
| General | Defaults · Test notifications |

An option marked ◌ has no effect just now, such as Curve while 5h is hidden. **Test notifications** plays the sound and shows one notification of each kind.

There are three styles: **Standard** (framed chips), **Minimal** (text alone) and **Neon** (vivid colors).

### Language

The band follows your system's language: French on a French system, English anywhere else. To choose one, use the **Language** button in the ⚙ panel or `/hud language en`.

### The /hud command

| Command | Effect |
| --- | --- |
| `/hud` | Hides the band or shows it again |
| `/hud on`, `/hud off` | Shows it or hides it |
| `/hud <option> on` or `off` | Shows or hides one option, for example `/hud timer off` or `/hud week on` |
| `/hud style [standard\|minimal\|neon]` | Changes the style (with no name: the next one) |
| `/hud language [auto\|en\|fr]` | Changes the language (with no name: the next one) |
| `/hud list` | The state of each option, by group |
| `/hud default` | Puts each option back to its default |

### In /config

The same options are in `/config`, or in `~/.claude/settings.json` under `pluginConfigs`. The **Advanced** group exists only there.

| Group | Option | Type | Default | Role |
| --- | --- | --- | --- | --- |
| Limits | `showFiveHour` | boolean | `true` | 5h: the 5-hour limit |
| Limits | `showWeek` | boolean | `true` | Week: the weekly limit |
| Limits | `showSpend` | boolean | `true` | Spend cap, when there is one |
| Limits | `limitAlerts` | boolean | `true` | Alerts: at 80% and 90%, at the reset, and on the forecast |
| Details | `showBars` | boolean | `true` | Bars in the limit chips |
| Details | `showPace` | boolean | `false` | Pace, + or - |
| Details | `showReset` | boolean | `true` | Reset: the time left before each limit resets |
| Details | `showSparkline` | boolean | `false` | Curve of the 5-hour limit over the last 5 hours |
| Details | `showForecast` | boolean | `true` | Forecast: ⚠ and the time left before 100% |
| Session | `showSession` | boolean | `false` | Cost of the session, and the context window |
| Session | `showDaily` | boolean | `false` | Today: the cost of all of today's sessions |
| Session | `showModel` | boolean | `false` | Model and effort |
| Session | `showTurn` | boolean | `false` | Timer: the running turn, then the last turn's figures |
| Activity | `showProgress` | boolean | `true` | Tasks: the Tasks and Background lines |
| Activity | `fullLabels` | boolean | `true` | Full text, one item per line; off, cut at 40 characters |
| Activity | `showLoaded` | boolean | `true` | In use: skills, plugin agents, connectors and loaded tools |
| Activity | `showIssues` | boolean | `true` | Errors, and permissions waiting |
| Activity | `jobAlerts` | boolean | `true` | Job done: when work of a minute or more ends |
| Appearance | `style` | string | `standard` | `standard`, `minimal` or `neon` |
| Appearance | `themeColors` | boolean | `true` | Text in the theme's colors |
| Appearance | `waitSound` | boolean | `true` | A sound when Claude waits for your answer |
| Appearance | `language` | string | `auto` | `auto`, `en` or `fr` |
| Advanced | `sessionLabel` | string | `S` | Label of the cost chip |
| Advanced | `fiveHourLabel` | string | `5h` | Label of the 5-hour chip |
| Advanced | `weekLabel` | string |  | Label of the weekly chip; empty: `Week` or `Semaine`, by language |
| Advanced | `refreshSeconds` | number | `30` | Seconds between two readings of your usage (5 at least) |

## What it accesses

- **No network calls of its own.** It reads your usage from Claude Code.
- **Files:** it writes the limits it reads to `~/.claude/scripts/statusline/data/usage-limits-cache.json`, so that a status line script can reuse them. It writes no other file, apart from its settings and history, which Claude Code stores for it.
- **Processes:** on Windows, it starts PowerShell to play its sound file. It starts nothing else.
- **Actions:** it stops a background item when you click its **■**. It reads tool calls, prompts and permission requests to know what to show, and does not change them.

## Development

To run it from a folder, clone the repository and start Claude Code with `claude --plugin-dir ./Claude-Code-Better-Hud`.

```
claude plugin validate .
claude plugin test .
node scripts/check-options.mjs
```

The options are described once, in the `OPTIONS` table of `hooks/register.tsx`. The last command checks that `plugin.json` and the tables of both READMEs agree with it.

Bugs and ideas are welcome in the [issues](https://github.com/DevLan-Fargus/Claude-Code-Better-Hud/issues).

## License

[MIT](LICENSE), by **Fargus**.
