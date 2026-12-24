# Getting started

For everyone who has not used Claude Code before. No programming knowledge needed to follow along.

## What is Claude Code?

Claude Code is Claude with access to a folder on your computer. It can read files there, change them and run programs, instead of only talking about them. You describe what you want, and it does the work step by step.

You can use it in a terminal, but you do not have to. The **Claude desktop app has it built in**: it is the **Code** tab.

## Your first session

1. **Install the app** for macOS, Windows or Linux and sign in. The [official guide](https://code.claude.com/docs/en/desktop-quickstart) has the downloads. The Code tab needs a paid Claude plan.
2. **Open the Code tab** at the top of the sidebar.
3. **Choose where it runs:** pick **Local**, so Claude works on your computer.
4. **Choose a folder.** Start with a new, empty one or a copy. Claude can change files in it.
5. **Say what you want.** For example: *"Make a small web page with a countdown to New Year's Eve and open it."*

Claude asks before it does certain things, depending on the permission mode you choose. Read what it wants to do before you agree, especially when it wants to delete something or send something out.

## Words you will meet

| Word | Meaning |
|---|---|
| **Model** | Which Claude does the work. Haiku is small and quick, Sonnet is the all-rounder, Opus is for hard work, Fable is for the hardest. Larger models use up your limits faster. |
| **Effort** | How thoroughly Claude thinks, from Low to Max. More effort takes longer and uses more. |
| **Context** | Everything Claude has in view in a chat. It grows with every message, and long chats use more. |
| **Subagent** | A helper that Claude sends off with part of the work. |
| **Mod** | A small extension that changes how Claude Code looks or behaves. |
| **Plugin** | The package a mod comes in. That is why the app says "plugins". |
| **Marketplace** | A list of plugins you can install from. This repository is one. |

## Four habits that save usage

1. **New task, new chat.** Claude sends the whole conversation along with every step. Old topics cost you without helping.
2. **Say what "done" looks like.** One clear message beats five corrections.
3. **Do not use the strongest model for everything.** Renaming files does not need Opus. [auto-model](../auto-model/README.md) takes care of that.
4. **Think twice before you pick up an old chat.** After a longer break Claude has to read all of it again. For a new topic, start fresh. To go on with the old one, [catch-me-up](../README.md#catch-me-up) can give you a summary to paste into a new chat.

## Your first mod

Start with **plan-progress**: you see at once what it does, and it does not change how Claude works on your task apart from asking it to report its steps.

1. Follow the [install steps](../README.md#install-in-the-desktop-app) and pick plan-progress.
2. Type `/reload-plugins`.
3. Give Claude a task with several steps. A bar appears above the prompt box.

Then add auto-model to save usage. flightdeck is worth it when you want to watch closely or work with many subagents. catch-me-up helps when you often return to a chat after a break.

## Read on

- [Get started with the desktop app](https://code.claude.com/docs/en/desktop-quickstart)
- [Everything the Code tab can do](https://code.claude.com/docs/en/desktop)
- [Choosing model and effort](https://code.claude.com/docs/en/model-config)
- [What mods are and when to trust them](https://code.claude.com/docs/en/plugins/mods/overview)
