# Notes (`project-notes`)

A simple notepad beside the chat in the Code tab of the Claude desktop app. Each chat has its own text, and below it you can read those of the project's other chats.

<img src="../docs/notes.png" width="420" alt="A notepad beside the chat, with the notes of another chat below it">

## What it does

- **Saves while you type.** The top right says when everything is saved.
- **Belongs to its chat.** Delete the chat, and its notes go too. Closing or archiving it keeps them.
- **Shows the others.** The notes of other chats with the same project folder are below your own, to read. A chat without a folder shows only its own.
- **Comes along.** When a chat without a folder moves to a project, its notes move with it.

For separate ideas or tasks, there is [Cards](../project-cards). Both share one panel, each with its own tab.

## Install

**With the [toolbar](../mod-dock)** (recommended, not required), click its Notes icon.

**Without the toolbar:**

```
claude plugin install project-notes --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## Commands

Type these into the message box:

- `/notes` opens the notes beside the chat, `/notes close` hides them.
- `/notes add Buy milk` adds that text at the end.

There is nothing to set.

## Good to know

- Notes from before version 0.11 belonged to the whole project. They are shown as **Older notes**, and a button moves them into the chat you are in.
- Notes made outside the desktop app belong to the project and stay until you delete them.
- Up to version 0.4, this mod had the cards too. They are now a mod of their own, which starts empty.
- Your notes stay on your computer, in Claude's plugin folder.
