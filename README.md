<p align="center">
  <img src="docs/banner.png" alt="Dock mods for Claude: cards, notes, popups and a game overlay for the Code tab of the Claude desktop app">
</p>

<p align="center">
  <b><a href="#install">Install</a></b> &nbsp;·&nbsp;
  <a href="#the-mods">The mods</a> &nbsp;·&nbsp;
  <a href="#do-i-need-the-toolbar">Do I need the toolbar?</a> &nbsp;·&nbsp;
  <a href="#update">Update</a> &nbsp;·&nbsp;
  <a href="#good-to-know">Good to know</a>
</p>

Five small mods that you can mix as you like. Take one, take all, and switch them on only where you want them.

## The mods

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Mod | What it does |
| :---: | :--- | :--- |
| <img src="docs/icons/toolbar.svg" width="36" alt=""> | **[Toolbar](mod-dock)**<br>recommended | A slim row above the message box with an icon for each mod. Click an icon to turn that mod on or off. |
| <img src="docs/icons/cards.svg" width="36" alt=""> | **[Cards](project-cards)** | Your ideas and tasks as cards beside the chat. One click starts a card right away, or puts it into the message box first. Cards from the project's other chats stand below, in blue. When something has to wait, such as a website that is down, Claude offers to save it as a card. |
| <img src="docs/icons/notes.svg" width="36" alt=""> | **[Notes](project-notes)** | A simple notepad beside the chat, with its own text for each chat. Below it you can read the notes of the other chats in the project. |
| <img src="docs/icons/notifications.svg" width="36" alt=""> | **[Notifications](notifications)** | A small popup with a sound when Claude has finished or waits for you, while you are in another program. |
| <img src="docs/icons/overlay.svg" width="36" alt=""> | **[Overlay](game-overlay)** | Your chats, cards and notes over a game, opened with Ctrl+Shift+Space. |

<p align="center">
  <a href="https://aphantasia-dev.github.io/dock-mods/slider/"><img src="https://aphantasia-dev.github.io/dock-mods/overlay.svg" alt="A slider over a game: on the left the overlay is on, with chats, a conversation and cards; on the right it is off"></a><br>
  <b><a href="https://aphantasia-dev.github.io/dock-mods/slider/">Drag the slider yourself</a></b><br>
  <sub>Game in the background: <a href="https://commons.wikimedia.org/wiki/File:Ace_Combat_7_Skies_Unknown_gameplay.png">Ace Combat 7: Skies Unknown</a> © Bandai Namco Entertainment America, <a href="https://creativecommons.org/licenses/by/3.0">CC BY 3.0</a>, darkened and shown with our overlay on top. Not affiliated with or endorsed by Bandai Namco.</sub>
</p>

<details open>
<summary><b>See them in action</b></summary>
<br>

<table>
  <tr>
    <td align="center" valign="top" width="50%"><b>Cards</b><br><br><img src="docs/cards.png" width="360" alt="Cards beside the chat, each with buttons to edit, adjust, add an image, delete, use and start. Below them, in blue, a card from another chat"></td>
    <td align="center" valign="top" width="50%"><b>Notes</b><br><br><img src="docs/notes.png" width="360" alt="A notepad beside the chat, with the notes of another chat below it"><br><br><b>Notifications</b><br><br><img src="docs/notification.png" width="340" alt="A popup that says: Project my-game has finished its work"></td>
  </tr>
</table>

</details>

## Do I need the toolbar?

**No. Every mod works on its own. But we highly recommend the toolbar, because it makes all of them much easier to use.**

![The toolbar above the message box: Cards and Notes on the left, Overlay and Notifications on the right](docs/toolbar.png)

| | With the toolbar | Without it |
| :--- | :--- | :--- |
| **Add a mod** | Click its icon | Install it yourself |
| **Turn it on or off in a project** | Click its icon | Use Claude's plugin commands |
| **New project** | It asks which mods you want, before Claude starts | Mods stay as you installed them |
| **Change settings** | Switches and sliders in a panel | Type commands, such as `/cards settings` |
| **Update** | A blue dot tells you, one click updates | Type commands in a terminal |

## Install

Pick one of three ways:

| | Best if you |
| :--- | :--- |
| **[A. Step by step](#a-step-by-step-recommended)** (recommended) | want the toolbar and then choose your mods |
| **[B. Everything at once](#b-everything-at-once)** | want all five right away |
| **[C. Only single mods](#c-only-single-mods-without-the-toolbar)** | do not want the toolbar |

### A. Step by step (recommended)

**Step 1: Install the toolbar**

1. Open the **Code** tab of the Claude desktop app.
2. Click **+** next to the message box, then **Plugins**.
3. Choose **Add marketplace** and enter `aphantasia-dev/dock-mods`.
4. Add the plugin **mod-dock**. That is the toolbar.

**Step 2: Choose your mods**

Open a project. The toolbar appears above the message box and asks which mods you want there. Switch on the ones you like and click **Use these**. The toolbar installs them for you.

![The toolbar asks in a new project which mods you want](docs/question.png)

**Step 3: Turn on Notifications and Overlay**

These two count for all your projects, so the toolbar does not ask about them. Click their icons on the right side of the toolbar.

That is all. Click any icon again to turn its mod off.

> [!TIP]
> You do not see the toolbar? Start a new session in the Code tab.

### B. Everything at once

**In the Claude app:** paste this into the message box of a session in the Code tab. Claude asks for your permission and then installs all five.

```text
Please install these five Claude Code plugins for me, one after another:
mod-dock, project-cards, project-notes, notifications, game-overlay
For each one, run:
claude plugin install <name> --marketplace aphantasia-dev/dock-mods
If the command "claude" is not found, use the program from the
environment variable CLAUDE_CODE_EXECPATH instead.
```

**Or in a terminal**, if you have the `claude` command there:

```
claude plugin install mod-dock --marketplace aphantasia-dev/dock-mods
claude plugin install project-cards@dock-mods
claude plugin install project-notes@dock-mods
claude plugin install notifications@dock-mods
claude plugin install game-overlay@dock-mods
```

Then start a new session. This turns the mods on in all your projects. With the toolbar you can turn each one off again where you do not need it.

### C. Only single mods, without the toolbar

Do the same as in **A, step 1**, but add the plugin you want instead of `mod-dock`. Or use a terminal:

| Mod | Plugin | In a terminal | Then |
| :--- | :--- | :--- | :--- |
| **Cards** | `project-cards` | `claude plugin install project-cards --marketplace aphantasia-dev/dock-mods` | Type `/cards` |
| **Notes** | `project-notes` | `claude plugin install project-notes --marketplace aphantasia-dev/dock-mods` | Type `/notes` |
| **Notifications** | `notifications` | `claude plugin install notifications --marketplace aphantasia-dev/dock-mods` | Type `/notifications test` |
| **Overlay** | `game-overlay` | `claude plugin install game-overlay --marketplace aphantasia-dev/dock-mods` | Press Ctrl+Shift+Space |

You can add the toolbar at any time later. It finds the mods you already have.

## Update

**With the toolbar:** a blue dot on the gear means that a mod has an update. Open the settings, choose the mod and click **Update**. Your notes, cards and settings stay.

<details>
<summary><b>Without the toolbar</b></summary>
<br>

```
claude plugin marketplace update dock-mods
claude plugin update project-cards@dock-mods
```

Use the plugin name of your mod in the second line. If you installed it for one project only, run the line in that project's folder and add `--scope local`.

The **Update** button came with version 0.5.0 of the toolbar. If yours is older, update it this way once, with `mod-dock@dock-mods`.

</details>

## Good to know

- **Windows is what these were built and tested on**, with Claude Code 2.1.358. macOS and Linux are untested. The overlay, Notifications, adding images to cards, opening them and jumping to another session work on Windows only.
- **For the desktop app.** The toolbar shows nothing in a terminal.
- **Cards and notes belong to the chat you made them in.** All chats with the same project folder show them. If you delete that chat, its cards and notes are deleted too. Closing or archiving it keeps them.
- **Your text stays on your computer.** The one exception is **Adjust with AI**, which sends the text of that card to Claude through your own account.
- **The toolbar looks for updates on GitHub.** It only reads version numbers and sends nothing about you or your projects.
- **Like every mod, they run with your permissions.** The code is all here to read, except for two files of the overlay that are [Microsoft's own](game-overlay#good-to-know).
- **This is an unofficial project**, not made by Anthropic.

## Questions, ideas or problems?

[Open an issue](https://github.com/aphantasia-dev/dock-mods/issues) and say which mod it is about. Its version is on its settings page.

## License

[MIT](LICENSE), except for Microsoft's files in `game-overlay/hooks/parts`, which have their own license there, and the Ace Combat 7 picture in `docs/overlay.svg`, `docs/overlay.webp` and `docs/slider`, which is under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0).
