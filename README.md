# claude-modkit

Four mods for Claude Code that make the **Code tab of the Claude desktop app** easier to follow and easier on your usage. One catalog, plain instructions, no terminal needed.

| Mod | What you get | Made by |
|---|---|---|
| **[auto-model](#auto-model)** | Every message gets a model and an effort that fit the work | this repository |
| **[plan-progress](#plan-progress)** | A live progress bar above the prompt box, so you see how far a task is | [zycck](https://github.com/zycck/claude-mods) |
| **[flightdeck](#flightdeck)** | A side pane with model, context, cost, permission checks and subagents | [scasella](https://github.com/scasella/claude-flightdeck) |
| **[catch-me-up](#catch-me-up)** | A side pane that sums up the chat, so you find your way back after a break | [oliverow](https://github.com/oliverow/catch-me-up) |

New to Claude Code? Start with **[Getting started](docs/getting-started.md)**. It explains the app, models, effort and mods in plain words. For better results, see [Recommended skills](#recommended-skills).

> This is a community project. It is not made, endorsed or supported by Anthropic.

## Install in the desktop app

You need the [Claude desktop app](https://code.claude.com/docs/en/desktop-quickstart) with a paid Claude plan.

1. Open the **Code** tab and start a local session.
2. Type `/status` and check the **Claude Code** row. It should say 2.1.308 or newer. If not, update the app.
3. Click **+** next to the prompt box and open the plugin browser: **Add plugins**, or **Plugins** and then **Browse plugins**.
4. Add this marketplace: `Stuhlsen/claude-modkit`
5. Pick the mods you want and install them for your user account.
6. Type `/reload-plugins`, or start a new session.

The menu entries differ a little between app versions. The official guide is [Install plugins in the desktop app](https://code.claude.com/docs/en/desktop#install-plugins).

<details>
<summary>Install from a terminal instead</summary>

This needs the separate [`claude` command](https://code.claude.com/docs/en/quickstart). Mods installed this way show up in the desktop app too.

```sh
claude plugin marketplace add Stuhlsen/claude-modkit
claude plugin install auto-model@stuhlsen-mods
claude plugin install plan-progress@stuhlsen-mods
claude plugin install flightdeck@stuhlsen-mods
claude plugin install catch-me-up@stuhlsen-mods
```

On macOS, Linux or Git Bash, [`setup.sh`](setup.sh) does all of it in one go, and updates everything when you run it again. It also adds the [progress bar rule](rules/progress-bars.md) to your `~/.claude/CLAUDE.md`.

</details>

## The mods

### auto-model

Most people leave the model picker on the strongest model and pay for it with their usage limits, even for "rename this file". auto-model looks at each message first and decides what the work needs.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/auto-model-dark.svg">
  <img alt="Haiku judges your message. The first real task of a chat gets a model and an effort, never above the model set in the app. Later messages change the effort, and the model if needed. Claude then works with that pick, and every subagent gets its own." src="docs/images/auto-model-light.svg">
</picture>

- **It never goes above your choice.** The model set in the app is the upper limit.
- **It can change its mind.** A chat moves up to a larger model as soon as a task needs it, and down again only [where that is cheap](auto-model/README.md#what-it-does).
- **You stay in charge.** Change model or effort in the app, and that holds for the chat.
- **When unsure, it does not switch.** The chat keeps its model, and you get a suggestion if a larger one might fit better.
- **It can learn from you.** `/auto-model too-weak` marks a wrong pick, `/auto-model report` shows how well it does.

The footer shows the current pick, for example `Auto: Sonnet · Low`. Click it to turn the mod off or on. A marker under each message shows what ran, and `/auto-model history` opens a pane with the models of your latest chats.

What it costs: about one extra second per message, and one short Haiku request on your own plan. All details, commands and limits are in the **[auto-model guide](auto-model/README.md)**.

### plan-progress

Claude splits a task into steps, and the bar fills as it works. It turns green when the task is done and tells you when Claude needs an answer.

![A progress bar above the prompt box of the Claude desktop app](https://raw.githubusercontent.com/zycck/claude-mods/aa1c260a1fd0f73f7845262ac0937ed21832793a/media/plan-progress.gif)

*Recording by [zycck](https://github.com/zycck/claude-mods), MIT license.*

Claude has to create the bar itself and sometimes skips it. The [progress bar rule](rules/progress-bars.md) makes that rarer: paste it into the file `CLAUDE.md` in the `.claude` folder of your home directory.

Commands: `/progress` shows or hides the bars, `/plan-progress-settings` opens the settings.

### flightdeck

Type `/flightdeck` to open a pane that shows what is going on: model and effort, how full the context is, cost, usage limits, permission checks and every running subagent.

![The flightdeck pane next to a session](https://raw.githubusercontent.com/scasella/claude-flightdeck/626cc0b46d417f81bbff9f5ba3b49abaf8912a85/docs/media/docked-pane.png)

*Screenshot by [scasella](https://github.com/scasella/claude-flightdeck), MIT license. It shows the terminal version. The desktop app draws the same content in its own style.*

#### How to read the pane

**Where are my usage limits?** In the top box, on the line that starts with the cost. The example below means: 52% of the 5-hour limit is used and it resets in 2 hours, 7% of the weekly limit is used and it resets in 6 days and 11 hours.

```text
effort ■ ■ □ □ medium    mode auto    148 req
ctx ▰▰▰▰▱▱▱▱▱▱ 44%  174k/400k  ⟲3
$31.33   5h ▰▰▰▱▱ 52% ↻2h00m   7d ▱▱▱▱▱ 7% ↻6d11h
last req  ttft 2.0s
```

| You see | It means |
|---|---|
| `effort`, `mode`, `148 req` | Current effort, permission mode and the number of requests to the model so far |
| `ctx 44% 174k/400k` | How full the chat's memory is. Shortly before 100%, Claude Code summarizes the chat. |
| `⟲3` | The chat has been summarized 3 times |
| `$31.33` | Estimated cost of this session at API prices. With a subscription, this is not an extra bill. |
| `5h 52% ↻2h00m` | **5-hour limit:** share already used, and the time until it resets |
| `7d 7% ↻6d11h` | **Weekly limit:** share already used, and the time until it resets |
| `ttft 2.0s` | How long the last request took until the answer began |
| **GATE** | Permission checks. Green: allowed without asking. Blue: approved by auto mode or by you. Amber: waiting. Red: denied. |
| `file`, `shell`, `other` | The same checks by kind of tool. Select one to see its latest checks. |
| **Session log** | Your messages, subagents, edits and errors, with the time |

The limits belong to your whole plan, not only to this chat. They appear after the first answer and only if your plan reports them. The pane shows the first two. From 80% the bar changes to the warning color. A narrow pane hides the reset times, a very narrow one also a limit, so drag it wider if something is missing.

#### Settings

By default the pane opens with every session. If you prefer to open it yourself, turn off **Open on start** in the plugin's settings. `setup.sh` does that for you.

Together with auto-model it shows the model that really runs, not the one set in the app.

### catch-me-up

You come back to a chat after lunch, or after a week, and no longer know where you were. Type `/catch-me-up` and a pane tells you: why the chat started, what was done, what came out of it, where things stand and what is waiting for you.

- **It keeps itself up to date.** After each answer in which Claude used a tool, Haiku updates the summary. **Refresh** does it right away, **Rebuild** starts over.
- **It saves usage after a long break.** Picking up an old, long chat makes Claude read all of it again. Click **Copy** instead, start a new chat and paste the summary there. Read it first, because a summary can leave something out.
- **It speaks your language.** Set **Language** in the plugin's settings, for example to `German`.
- **It can wait until you ask.** Turn off **Update the summary after each turn**, and nothing is sent to Haiku until you type `/catch-me-up` or press a button in the pane.

What it costs: one short Haiku request per update, on your own plan.

By default the pane opens with every session. Turn off **Open the pane when a session starts** if you prefer to open it yourself. `setup.sh` does that for you.

**Together with flightdeck:** Claude Code shows [one mod pane at a time](https://github.com/anthropics/claude-code/issues/103696) and turns the others into tabs. Switch with `/flightdeck` and `/catch-me-up`.

## Recommended skills

A skill is a saved set of instructions that Claude follows for a certain kind of task. These are not mods and not part of this catalog. They are our picks for newcomers, sorted by the moment they help.

| When | Skill | What it does for you |
|---|---|---|
| Before building | [grill-me](https://github.com/mattpocock/skills) by Matt Pocock | Asks you questions until it is clear what you want, and suggests an answer to each |
| While building | [frontend-design](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/frontend-design) by Anthropic | Web pages and interfaces look less like a default template |
| After building | `/code-review`, built in | Looks for bugs in your changes |
| Before publishing | `/security-review`, built in | Looks for security problems in your changes |

**grill-me** needs [Node.js](https://nodejs.org). Run this in a terminal, then start a new session and type `/grill-me`:

```sh
npx skills add mattpocock/skills --skill grill-me --skill grilling -g -a claude-code
```

`grilling` holds the actual instructions, so install both. With `-g` the skill works in every folder. Without it, only in the project folder you run the command in.

**frontend-design:** in the app's plugin browser, search for `frontend-design` and install it. From a terminal:

```sh
claude plugin install frontend-design@claude-plugins-official
```

If it is not found, run `claude plugin marketplace add anthropics/claude-plugins-official` first.

**The two built-in commands** need a project that uses [Git](https://git-scm.com), and like any request they count toward your usage limit.

Unlike the mods above, these skills are **not pinned to a reviewed version**: you get what their authors publish now. A skill can make Claude run things, so read it before you install it.

## Is this safe?

A mod is code that runs with your permissions. Anthropic's advice is to [install mods only from people you trust](https://code.claude.com/docs/en/plugins/mods/overview#decide-whether-to-trust-a-mod), and that includes this repository. Here is what we checked, so you can decide for yourself:

| Mod | Reviewed version | Network | Reads | Changes |
|---|---|---|---|---|
| auto-model | 0.5.0, in this repository | Haiku requests through Claude Code, on your own plan | your message, the last exchange and the tasks given to subagents | model and effort of a request |
| plan-progress | [`aa1c260`](https://github.com/zycck/claude-mods/tree/aa1c260a1fd0f73f7845262ac0937ed21832793a) (1.0.0) | a version check at the GitHub API, which you can turn off | the plan Claude sends it, subagent activity, your system language and theme (through small system commands) | adds a tool and a short instruction for Claude. Its **Update** button runs `claude plugin update`. |
| flightdeck | [`626cc0b`](https://github.com/scasella/claude-flightdeck/tree/626cc0b46d417f81bbff9f5ba3b49abaf8912a85) (0.6.2) | none | tool calls, prompts, subagent answers, for display | nothing |
| catch-me-up | [`3da934d`](https://github.com/oliverow/catch-me-up/tree/3da934daa0843018dd792dacc3d5c6f41a0044ca) (0.3.2) | Haiku requests through Claude Code, on your own plan | your messages, Claude's answers, shortened tool calls and results, and the output of three read-only Git commands | nothing in the chat. It keeps the summaries of the last 100 chats on your computer, unencrypted. |

- **Pinned versions.** The three mods from other authors are not copied. The [catalog](.claude-plugin/marketplace.json) points to the exact commit that was reviewed, so a new version cannot reach you unnoticed through this catalog.
- **What "reviewed" means.** The code was read with the help of Claude, looking for network access, started programs, file access and changes to prompts or permissions. It is not a professional security audit.
- **Check it yourself.** `claude plugin validate <folder>` lists what a mod hooks into and calls, without running it.

## Update or remove

In the app, click **+**, then **Plugins**, then **Manage plugins** to update, turn off or remove a mod. From a terminal:

```sh
claude plugin marketplace update stuhlsen-mods
claude plugin update auto-model@stuhlsen-mods
claude plugin uninstall auto-model@stuhlsen-mods
```

## Where the mods run

What counts is **where Claude works**, not the device you look at. A cloud session works on a server, so the mods on your computer are not there, even if you open the session on that computer.

| Session | Do the mods run? |
|---|---|
| Local session | Yes, the ones installed on that computer |
| Local session, steered from your phone or browser with [Remote Control](https://code.claude.com/docs/en/remote-control) | Yes, but markers and panes only show on the computer |
| [Cloud session](https://code.claude.com/docs/en/claude-code-on-the-web), opened on any device | Not the ones installed on your computer |
| Cloud session [pulled into a terminal](https://code.claude.com/docs/en/claude-code-on-the-web#from-cloud-to-terminal) with `claude --teleport` | Yes, the ones installed on that computer. From then on it is a separate local copy |
| SSH session | Not the ones installed only on your computer |
| WSL session in the desktop app | No |

A cloud session can load plugins that you [add to your claude.ai account](https://code.claude.com/docs/en/plugins/install#install-a-plugin). We have not tested these mods there, and what they draw may be missing. See also the official list of [where mods run](https://code.claude.com/docs/en/plugins/mods/overview#where-mods-run).

## Good to know

- **Tested on** Windows 11 with Claude Code 2.1.355 (desktop app) and 2.1.308 (terminal). On macOS 27.2.1 with Claude Code 2.1.355 (desktop app), a first check on 2026-12-24 showed that auto-model, plan-progress and flightdeck install, load and draw; longer use is still to come. catch-me-up is new here and so far only tried on Windows. Reports from macOS and Linux are welcome.
- **Nothing happens after installing?** Type `/reload-plugins`. If that does not help, see [Why a mod does nothing](https://code.claude.com/docs/en/plugins/mods/troubleshoot#find-out-why-a-mod-does-nothing).

Something is wrong or unclear? [Open an issue](https://github.com/Stuhlsen/claude-modkit/issues). Wrong picks by auto-model are especially useful: tell us the message, what it picked and what would have been right. Please leave out private details.

If this helped you, a star helps others find it.

## Sources and credits

**Mods**
- [zycck/claude-mods](https://github.com/zycck/claude-mods): plan-progress by Kirill Serditov, MIT license
- [scasella/claude-flightdeck](https://github.com/scasella/claude-flightdeck): flightdeck by Stephen Casella, MIT license
- [oliverow/catch-me-up](https://github.com/oliverow/catch-me-up): catch-me-up by Oliver Wang, MIT license
- [tt-a1i/archify](https://github.com/tt-a1i/archify): draws the auto-model diagram ([source](docs/images/auto-model.workflow.json))
- [HeyCubit/effortless](https://github.com/HeyCubit/effortless): showed that letting Claude choose the effort is a good idea. auto-model is written from scratch.

**Official documentation**
- [Get started with the desktop app](https://code.claude.com/docs/en/desktop-quickstart)
- [Mods overview](https://code.claude.com/docs/en/plugins/mods/overview) and [Plugin security and trust](https://code.claude.com/docs/en/plugins/security)
- [Model configuration and effort levels](https://code.claude.com/docs/en/model-config)
- [How Claude Code uses prompt caching](https://code.claude.com/docs/en/prompt-caching)

auto-model and these pages were written with Claude Code. Claude and Claude Code are products of Anthropic.

## License

[MIT](LICENSE) for everything in this repository. The linked mods have their own MIT licenses.
