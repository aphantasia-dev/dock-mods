# Cards (`project-cards`)

Cards beside the chat in the Code tab of the Claude desktop app, for the ideas and tasks of a project. All chats with the same project folder share them.

<img src="../docs/cards.png" width="420" alt="Cards beside the chat, each with buttons to edit, adjust, add an image, delete, use and start. Below them, in blue, a card from another chat">

## What it does

- **Cards:** separate ideas or tasks that you can edit, drag into order, combine and delete. **Undo** takes back your last 10 changes, one at a time.
- **Archive:** keeps the last 50 cards you deleted in each project. You can restore them or delete them forever.
- **Start:** sends a card to Claude right away. If a task is already running, it asks you first.
- **Use:** puts a card into the message box, so you can change it before you send it. Once you send it, the card shows a green light while Claude works on it, and is marked as done afterwards.
- **Long cards fold.** A card with more than 6 lines shows the first 4. Click its text to see it all, and again to fold it. The card opened last has an orange outline.
- **Waiting cards:** when something outside holds up your work, such as a website that is down, Claude asks whether to save the rest as a card. Press **Start** on it later. If it still has to wait, the card stays.
- **Adjust with AI:** Claude rewrites a card so that it works better as a prompt. Your own text is kept and can be brought back.
- **Images:** add pictures to a card. The mod keeps its own copies, and deletes them once neither a card, **Undo** nor the archive needs them.

## Cards and chats

- **Your own first.** Cards from the project's other chats are blue and stand below your own, under **From other chats**. Each shows the name of its chat, and a click on that name opens it. Lists with 60 or more cards leave the names out.
- **Without a folder,** a chat shows only its own cards.
- **Deleting a chat deletes its cards** for good, also from the archive. Closing or archiving a chat keeps them. Cards from before version 0.11 stay.

## Install

**With the [toolbar](../mod-dock)** (recommended, not required), click its Cards icon.

**Without the toolbar:**

```
claude plugin install project-cards --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## Settings

With the [toolbar](../mod-dock), click its gear, then **Cards**. Without it, use `/cards settings`.

## Commands

Type these into the message box:

- `/cards` opens the cards beside the chat and lists all commands. `/cards close` hides them.
- `/cards add Fix the snow` adds a card with that text.
- `/cards archive` shows the cards you deleted.
- `/cards undo` takes back your last change.
- `/cards delete done` moves the finished cards to the archive.
- `/cards adjust on` or `off` decides whether Claude rewrites each new card.
- `/cards settings` shows all settings, `/cards long cards` the choices for one, and `/cards long cards two lines` changes it.

## Good to know

- When a chat without a folder moves to a project, its cards come along.
- Images and jumping to another session work on Windows only.
- Cards and images stay on your computer, in Claude's plugin folder. **Adjust with AI** sends the text of that one card to Claude and counts towards your usage.
- You can change where new cards go, how much of a long card is shown, what happens to finished cards, whether Claude offers waiting cards, and which model adjusts a card.
