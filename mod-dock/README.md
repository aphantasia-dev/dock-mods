# Toolbar (`mod-dock`)

A slim row above the message box in the Code tab of the Claude desktop app, with an icon for each of your mods. It works with any mod, not only the ones in this repository.

![The toolbar](../docs/toolbar.png)

## What it does

- **Turn mods on or off per project.** Click an icon. A green mark above it means the mod is on here. Other projects are not affected.
- **Ask in new projects.** The first time you open a project, it asks which mods you want there. You can also let it use your usual mods, or none.
- **Settings in one place.** The gear opens a panel with the settings of the toolbar and of each mod.
- **Uninstall.** Each mod's settings page has an Uninstall button. What the mod saved is kept unless you tick **Also delete everything it saved**.

![A new project asks which mods you want](../docs/question.png)

<img src="../docs/settings.png" width="420" alt="The settings page of the Notes mod">

## Install

```
claude plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## How it works

The toolbar reads Claude's own lists of installed plugins and changes them only by running `claude plugin install`, `uninstall` and `disable`. It takes mods off those lists and never deletes a mod's source files. Switching takes a few seconds, and waits while Claude is answering.

## For mod authors

Your mod shows up by itself once it is installed. To choose its icon and name, put a `dock.json` beside your `.claude-plugin` folder. Every field is optional:

```json
{
  "label": "Notes",
  "icon": "✎",
  "path": "M4 20l1.2-4.6L16.1 4.5",
  "groups": { "Cards": ["newCards", "undo"] }
}
```

- `label`: the name shown on hover and in the settings.
- `path`: the outline of the icon, as SVG path data on a 24 × 24 grid.
- `icon`: a single character, used where there is no `path`.
- `partOf`: the name of another mod that this one belongs to. One icon then switches both.
- `groups`: headings for the settings page, each with the names of the `userConfig` options below it.

The settings page itself comes from `userConfig` in your `plugin.json`.
