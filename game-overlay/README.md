# Overlay (`game-overlay`)

Your Claude chats over a game or any other program, for the Code tab of the Claude desktop app. **Ctrl+Shift+Space** opens it, and the same keys take you back to the game. You can choose other keys.

[![A slider over a game: on the left the overlay is on, with chats, a conversation and cards; on the right it is off](https://aphantasia-dev.github.io/dock-mods/overlay.svg)](https://aphantasia-dev.github.io/dock-mods/slider/)

**[Drag the slider yourself](https://aphantasia-dev.github.io/dock-mods/slider/)**

<sub>Game in the background: <a href="https://commons.wikimedia.org/wiki/File:Ace_Combat_7_Skies_Unknown_gameplay.png">Ace Combat 7: Skies Unknown</a> © Bandai Namco Entertainment America, <a href="https://creativecommons.org/licenses/by/3.0">CC BY 3.0</a>, darkened and shown with our overlay on top. Not affiliated with or endorsed by Bandai Namco.</sub>

## What it does

- **Your chats:** the list of your projects and chats, with a mark for those that are working, finished or waiting for you.
- **Read and write:** the chat itself, with a message box. Type `/` for your skills and commands.
- **Answer Claude:** allow or deny what Claude asks for, seeing all of it first, and answer its questions. Plans and very long requests have a button that takes you to Claude.
- **Your mods:** [Cards](../project-cards), [Notes](../project-notes) and the [toolbar](../mod-dock) work there as they do in Claude, if you have them.
- **With [Notifications](../notifications)**, the popup shows the keys, and they open the chat it tells you about.

Only the keys and the **back to the game** button at the bottom close it, so a stray click or Esc does not.

## Install

**With the [toolbar](../mod-dock)** (recommended, not required), click its Overlay icon. That turns it on or off in all your projects.

**Without the toolbar:**

```
claude plugin install game-overlay --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## Settings

With the [toolbar](../mod-dock), click its gear, then **Overlay**:

- **Smoothness:** how slowly the overlay fades in and out, from 0% (at once) to 100%. When it fades out, the game has your keyboard and mouse back already.
- **Keys:** click the field, hold the key or keys you want, such as `F9`, `Alt+O` or `Ctrl+Shift+Space`, and let go. The field shows what you hold, and nothing counts until all keys are let go. A click or Esc keeps the old ones. They then work only for the overlay, so with a letter alone you could not type that letter any more.

Without the toolbar, type these into the message box:

- `/overlay` shows both settings.
- `/overlay keys ctrl+alt+o` or `/overlay smoothness 50` changes one.

If another program already has the keys you choose, the overlay keeps the ones it had and tells you.

## Good to know

- 64-bit Windows with an Intel or AMD processor only. It uses Microsoft Edge WebView2, which is part of Windows 11 and of most Windows 10 computers. On macOS and Linux it does nothing.
- Claude has to be open. A chat that is asleep has to be opened once in Claude first.
- A game in exclusive fullscreen may hide it. Choose borderless or windowed fullscreen in the game's settings.
- While the overlay is on, no other program gets its keys.
- It sends nothing anywhere. While it is open, the chat it shows is kept in Claude's plugin folder on your computer and deleted when you close it. The list of your chats' names stays there, and a short log of when the overlay opened and over which program.

The window is the PowerShell script `hooks/overlay.ps1`. The two programs in `hooks/parts` are Microsoft's own, signed and unchanged, from the package [Microsoft.Web.WebView2 1.0.4443.33](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4443.33), under the license beside them.

## For mod authors

To show your mod's panel and row in the overlay, copy `hooks/overlay.ts` from `project-notes`. Its first lines explain it, and `project-notes/hooks/register.tsx` shows how it is used. No other mod has to know yours.
