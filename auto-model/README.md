# auto-model

Picks a model and an effort that fit the work, so easy work does not run on the most expensive settings. Subagents included.

**Install:** follow the [steps for the desktop app](../README.md#install-in-the-desktop-app), or in a terminal session:

```
/plugin install auto-model --marketplace Stuhlsen/claude-modkit
```

## What it does

Before Claude starts, Haiku, the smallest Claude model, reads your message and judges how hard the work is that it sets off. Not how long it is: a short "yes, build it" counts as whatever Claude proposed just before.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/images/auto-model-dark.svg">
  <img alt="Haiku judges your message. The first real task of a chat gets a model and an effort, never above the model set in the app. Later messages change the effort, and the model if needed. Claude then works with that pick, and every subagent gets its own." src="../docs/images/auto-model-light.svg">
</picture>

| Moment | What happens |
|---|---|
| First clear message of a chat | Model **and** effort are picked. A plain "hi" settles nothing yet. |
| Every later message | The effort changes. |
| The task outgrows the model | The chat moves **up** at once, for example from Sonnet to Opus. If Haiku is not sure enough, you get a suggestion instead: `→ Opus?` |
| The chat was compacted, or paused for over an hour | If the work at hand is easy, the chat moves **down** again. |
| Claude starts a built-in subagent | It gets a model and effort that fit its part of the work. |
| Haiku is unsure | The chat's model stays. A low or medium effort goes up one level. |
| Haiku does not answer | The chat's model stays, and the effort set in the app holds. |

**"I only ever see the effort change."** That is normal inside one chat. You see another model when you start a **new** chat with an easy task, and on subagents.

**Why it does not move down at every easy message:** every model has its own prompt cache. A switch makes Claude [read the whole conversation again](https://code.claude.com/docs/en/prompt-caching#switching-models). For a short "yes, go on" in a long chat that costs far more than the smaller model saves. After a compaction or a long pause most of the chat is read again anyway, so that is the moment to change. Moving up does not wait: work done by a model that is too weak costs more. An effort change [keeps the cache](https://code.claude.com/docs/en/prompt-caching#changing-effort-level) on current models. On older ones the mod leaves the effort alone.

### Examples

| Message | Typical pick |
|---|---|
| "Rename the variable foo to userCount" | Sonnet, Low |
| "Add a dark mode switch and remember the choice" | Sonnet, Medium |
| "Writes get lost when two people save. Find out why." | Opus, High |
| "Design the move to a multi-tenant architecture" | Opus, Extra high |

Chats use Sonnet or larger by default. Subagents may use Haiku.

## See what ran

- **Under each message** a small marker shows the model and effort that were picked, and what changed: `effort raised · Sonnet · High`. Subagents get one on their own row. For a message that is only a picture, the marker sits above the reply.
- **`/auto-model history`** opens a pane with your latest chats. Each bar is one message in the color of its model, and wider means more effort. That shows at a glance whether smaller models get used.

Messages from before the mod was installed have no marker.

## Your choice wins

- The model set in the app is the **upper limit**. Set it to the strongest one you are willing to use.
- Change the model or the effort in the app, and it holds for that chat. The mod then only suggests a larger model. `/auto-model on` hands both back.
- A model or effort set for a particular subagent stays.
- Click `Auto: …` in the footer, or type `/auto-model off`, to turn the mod off in this chat and all new ones. Other chats that are already open keep it until you turn it off there.

## Commands

| Command | What it does |
|---|---|
| `/auto-model` | shows the current pick and the reason |
| `/auto-model on`, `off` | turns the mod on or off |
| `/auto-model history` | opens the pane with the models of your latest chats |
| `/auto-model switch` | takes the suggested larger model, which then holds for that chat |
| `/auto-model too-weak`, `too-strong` | marks the last pick as wrong, optionally with a reason: `/auto-model too-weak missed the bug` |
| `/auto-model log` | shows the last 15 picks |
| `/auto-model stats` | shows how often each pick was made and what it used |
| `/auto-model report` | shows wrong picks, patterns, model changes and use |
| `/auto-model test` | checks the judge against 18 sample messages |

## Settings

You find them in the plugin's settings.

| Setting | Default | Meaning |
|---|---|---|
| Language | `en` | `en` or `de`. It sets the language of the mod's texts. The German commands (`an`, `aus`, `wechseln`, `zu-schwach` and so on) work with both. |
| Lowest effort | `low` | the mod never picks less |
| Highest effort | `xhigh` | the mod never picks more |
| Smallest model for chats | `sonnet` | `haiku`, `sonnet` or `opus` |
| Steer subagents too | on | off leaves subagents alone |

## What it costs, and what it saves

- **Time:** about one second before each message.
- **Usage:** one short Haiku request per message and per steered subagent. At API list prices that is well below a tenth of a cent.
- **Savings:** they depend on your work, so there is no promise here. `/auto-model report` compares your use with the same tokens on the model set in the app. That is a rough estimate, because another model would have written a different amount.
- **Changing the model has a price:** the new model reads the whole chat once. The report shows what that cost.

## Privacy

- **Sent:** your message, the last exchange and the tasks given to subagents go to Haiku, through Claude Code and your own Claude account. Nobody else gets them.
- **Stored on your computer:** time, session id, the message's id, for a picture without text a fingerprint of the reply, the first 60 characters of the message or of a subagent's short task description, the pick with its reason, the model set in the app, model changes, the use, your rating, and signs of a wrong pick (you changed the model or effort, asked again, or interrupted). Entries are kept for about 90 days, less with very heavy use.
- **Masking:** what looks like a password or key is masked before it is stored. That does not catch every form.

## Limits

- The app's model picker keeps showing your own setting. The footer shows what really runs.
- A chat that was already open when you installed the mod starts on the app's model. A resumed chat goes on with the model it had, unless you changed the model in the app or the break was longer than an hour and the next task is easy.
- The judge can be wrong. It passes its 18 samples, but those were chosen by us and your work is different.
- Subagents that come from other plugins are left alone.

## For developers

```sh
claude plugin validate auto-model
claude plugin test auto-model
```

| File | Content |
|---|---|
| [`hooks/register.tsx`](hooks/register.tsx) | the hooks: judge a prompt, rewrite a request, draw the footer, markers and history |
| [`hooks/logic.ts`](hooks/logic.ts) | the judge's prompt, the rules and the sample messages |
| [`hooks/log.ts`](hooks/log.ts), [`hooks/report.ts`](hooks/report.ts) | the local log and its evaluation |
| [`hooks/view.ts`](hooks/view.ts) | what the markers and the history pane show |
| [`hooks/texts.ts`](hooks/texts.ts) | English and German texts |

When you change the judge's prompt or the rules, raise `RULES` in `logic.ts` by one, so the report can compare before and after.
