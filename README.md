# Dock mods for Claude

Three mods for the **Code tab of the Claude desktop app**:

- **[Toolbar](mod-dock)** (`mod-dock`): a slim row above the message box with an icon for each of your mods. Click an icon to turn that mod on or off in the project you are in.
- **[Notes](project-notes)** (`project-notes`): notes and cards beside the chat, kept separately for each project.
- **[Notifications](notifications)** (`notifications`): a small popup with a sound when Claude has finished its work while you are in another program.

![The toolbar above the message box](docs/toolbar.png)

<img src="docs/notes.png" width="420" alt="Cards beside the chat, each with buttons to edit, adjust, add an image, delete and use">

<img src="docs/notification.png" width="368" alt="A popup that says: Project my-game has finished its work">

## Install

Install the toolbar. It offers the other two by itself, so you do not need to install them separately.

**In the desktop app:** click **+** next to the message box, then **Plugins**. Choose **Add marketplace**, enter `aphantasia-dev/dock-mods`, then add the plugin **mod-dock**.

**In a terminal session of Claude Code:**

```
/plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

**From a shell:**

```
claude plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

The toolbar then asks once in each project which mods you want there. Notifications is one switch for all your projects: click the bell.

To have one of them without the toolbar, use the same lines with `project-notes` or `notifications`.

## Update

A blue dot on the gear means that a mod has an update. Open the settings, choose the mod and click **Update**. Each mod updates on its own, and your notes, cards and settings stay.

This button came with version 0.5.0 of the toolbar. If you have an older version, or use a mod without the toolbar, update from a shell:

```
claude plugin marketplace update dock-mods
claude plugin update mod-dock@dock-mods
```

For Notes, run the second line in your project's folder as `claude plugin update project-notes@dock-mods --scope local`, or leave out `--scope local` if you installed it for all projects. For Notifications, use `notifications@dock-mods` the same way.

## Good to know

- **Windows is what these were built and tested on**, with Claude Code 2.1.358. macOS and Linux are untested. Notifications, adding images to cards, opening them and jumping to another session work on Windows only.
- All three are for the desktop app. The toolbar shows nothing in a terminal.
- Like every mod, they run with your permissions. The code is all here to read.
- What you write stays on your computer. The one exception is **Adjust with AI**, which sends the text of that card to Claude through your own account.
- To look for updates, the toolbar reads version numbers from GitHub. It sends nothing about you or your projects.

## License

[MIT](LICENSE)
