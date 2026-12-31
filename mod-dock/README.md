# Toolbar (`mod-dock`)

A slim row above the message box in the Code tab of the Claude desktop app, with an icon for each of your mods. It works with any mod, not only the ones in this repository. The other mods here also work without it, but it makes them much easier to use.

![The toolbar](../docs/toolbar.png)

## What it does

- **Turn mods on or off per project.** Click an icon. A green mark above it means the mod is on here. Other projects are not affected, except by a mod made to be on or off everywhere: those are at the right, before the line.
- **Ask in new projects.** The first time you open a project, it asks which mods you want there, and Claude starts once you have chosen. In chats without a folder it asks each time. You can also let it use your usual mods, or none.
- **Open the panel again.** If mods share a panel beside the chat, the button next to the gear closes it, and brings back what it showed last.
- **Mods from other places start off.** When you install a mod that is not from this repository, it is off in all projects until you click its icon. It gets the first letter of its name as an icon, or two smaller letters if another mod already has that one.
- **Settings in one place.** The gear opens a panel with the settings of the toolbar and of each mod from this repository, and puts it away again. Mods from other places only have their version, updates and Uninstall there.
- **Update each mod on its own.** A blue dot on the gear means that a mod has an update. Its settings page shows both versions and an Update button. Nothing updates by itself, and what the mod saved is kept.
- **Uninstall.** Each mod's settings page has an Uninstall button. What the mod saved is kept unless you tick **Also delete everything it saved**.

![A new project asks which mods you want](../docs/question.png)

<img src="../docs/settings.png" width="420" alt="The settings page of the Cards mod">

## Install

```
claude plugin install mod-dock --marketplace aphantasia-dev/dock-mods
```

The [main page](../README.md#install) also has the steps for the desktop app.

## Commands

Type these into the message box:

- `/mods` lists your mods, whether they are on, and all commands.
- `/mods notes` turns that mod on or off. `/mods notes on` and `/mods notes off` do only the one.
- `/mods open` and `/mods close` show and hide the panel beside the chat.
- `/mods settings` opens all settings, `/mods settings notes` those of one mod.
- `/mods updates` looks for updates.

## How it works

The toolbar reads Claude's own lists of installed plugins and changes them only by running `claude plugin install`, `uninstall`, `disable`, `update` and `marketplace update`. It takes mods off those lists and never deletes a mod's source files. Switching takes a few seconds, and waits while Claude is answering.

To look for updates, it reads the version numbers of your installed mods from GitHub (`raw.githubusercontent.com`), about once an hour while Claude is open and when you open the settings. It sends nothing about you or your projects. Only mods in public GitHub repositories that have a version number can be checked.

## For mod authors

Your mod shows up by itself once it is installed. To choose its icon and name, put a `dock.json` beside your `.claude-plugin` folder. Every field is optional:

```json
{
  "label": "Notes",
  "icon": "✎",
  "path": "M4 20l1.2-4.6L16.1 4.5",
  "groups": { "Cards": ["newCards", "longCards"] }
}
```

- `label`: the name shown on hover and in the settings.
- `path`: the outline of the icon, as SVG path data on a 24 × 24 grid.
- `icon`: a single character, used where there is no `path`.
- `everywhere`: `true` makes its icon one switch for all projects, at the right of the row.
- `rests`: `true` if the mod does nothing while its name is in the toolbar's `off` value. The toolbar then hides it first and unloads it once it has been off for 5 minutes. Until then it is back at once, while the app loads and unloads mods at most once a minute. Once such a mod has been used in one project, the toolbar installs it for all projects, where it rests until it is turned on there. So it is ready at once in a new project, and is not unloaded again. Let your mod begin its work only once it is on, as `hooks/register.tsx` of `project-notes` does.
- `sliders`: settings to draw as a slider, such as `{ "volume": { "step": 5, "unit": "%" } }`. Each has to be a `number` with `min` and `max` in your `userConfig`.
- `keys`: a list of settings that are keys to press together, such as `["open"]`. Each has to be a `string` in your `userConfig`, and holds text such as `Ctrl+Shift+Space`, `Alt+O` or `F9`: one key, alone or with any of Ctrl, Shift and Alt. Claude tells of no key that is let go, so the first complete keys pressed count. If your mod can hear more, it can say what is held: see `wantsKeys` in [the types](types/index.d.ts).
- `test`: adds a **Test** button to your settings page, with this text beside it. Pressing it, or changing a setting, writes `{ name, values }` to this mod's state `tested`, which your mod hears with a hook on `state.set` for `{ plugin: 'mod-dock', key: 'tested' }`.
- `partOf`: the name of another mod that this one belongs to. One icon then switches both.
- `groups`: headings for the settings page, each with the names of the `userConfig` options below it.

If your repository holds several mods, list each one with a `git-subdir` source in `marketplace.json`. With a relative path such as `./my-mod`, updating one mod also loads the new version of the others in sessions that are open.

The settings page itself comes from `userConfig` in your `plugin.json`. The toolbar shows it only for mods from the same repository as itself, so `sliders`, `keys`, `test` and `groups` are for those. For any other mod it shows the version, updates and Uninstall.

### Keeping something for each project

A chat without a folder has a temporary one, and moves to a real project once Claude knows where the work is. What your mod saved under the temporary folder would be left behind. So do not ask for the folder yourself: copy `hooks/project.ts` from `project-notes`. Its first lines show how to use it, and what you saved then comes along.

### A tab in the shared panel

Notes, Cards and the settings share one panel beside the chat. To give your mod a tab there, copy `hooks/panel.tsx` from `project-notes`, change the two lines under its imports, and declare the type `Tab` from its `types/index.d.ts` in yours. `project-notes/hooks/register.tsx` shows how it is used. No other mod has to know yours.
