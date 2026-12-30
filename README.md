# Dock mods for Claude

Two mods for the **Code tab of the Claude desktop app**:

- **[Toolbar](mod-dock)** (`mod-dock`): a slim row above the message box with an icon for each of your mods. Click an icon to turn that mod on or off in the project you are in.
- **[Notes](project-notes)** (`project-notes`): notes and cards beside the chat, kept separately for each project.

![The toolbar above the message box](docs/toolbar.png)

<img src="docs/notes.png" width="420" alt="Cards beside the chat, each with buttons to edit, adjust, add an image, delete and use">

## Install

Install the toolbar. It offers Notes by itself, so you do not need to install that separately.

**In the desktop app:** click **+** next to the message box, then **Plugins**. Choose **Add marketplace**, enter `aphantasia-dev/dock-mods`, then add the plugin **mod-dock**.

**In a terminal session of Claude Code:**

```
/plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

**From a shell:**

```
claude plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

The toolbar then asks once in each project which mods you want there.

To have Notes without the toolbar, use the same lines with `project-notes`.

## Good to know

- **Windows is what these were built and tested on**, with Claude Code 2.1.358. macOS and Linux are untested. Adding images to cards, opening them and jumping to another session work on Windows only.
- Both mods draw for the desktop app. The toolbar shows nothing in a terminal.
- Like every mod, they run with your permissions. The code is all here to read.
- What you write stays on your computer. The one exception is **Adjust with AI**, which sends the text of that card to Claude through your own account.

## License

[MIT](LICENSE)
