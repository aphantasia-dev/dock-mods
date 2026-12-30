# Notes (`project-notes`)

A notepad beside the chat in the Code tab of the Claude desktop app. Each project has its own notes and its own cards.

<img src="../docs/notes.png" width="420" alt="Cards beside the chat, each with buttons to edit, adjust, add an image, delete and use">

## What it does

- **Notes:** one free text per project, saved while you type.
- **Cards:** separate ideas or tasks that you can edit, drag into order, combine and delete. A deleted card can be brought back for a few seconds.
- **Use:** puts a card into the message box. Once you send it, the card shows a green light while Claude works on it, and is marked as done afterwards.
- **Adjust with AI:** Claude rewrites a card so that it works better as a prompt. Your own text is kept and can be brought back.
- **Images:** add pictures to a card. The mod keeps its own copies, and deletes them along with the card.

## Install

With the [toolbar](../mod-dock) installed, click its Notes icon. Without the toolbar:

```
claude plugin install project-notes --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## Good to know

- Images and jumping to another session work on Windows only.
- Notes, cards and images stay on your computer, in Claude's plugin folder. **Adjust with AI** sends the text of that one card to Claude and counts towards your usage.
- You can change where new cards go, how much of a long card is shown, what happens to finished cards, how long Undo stays, and which model adjusts a card.
