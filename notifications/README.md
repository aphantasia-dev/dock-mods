# Notifications (`notifications`)

A small popup in a corner of the screen when Claude has finished its work in a project, or waits for you, while you are in another program, for the Code tab of the Claude desktop app.

## What it does

- **Tells you when Claude is done:** "Project my-game has finished its work", with the name of the session. If a reply ended with an error, it says so.
- **Tells you when Claude waits for you:** it needs a permission, has a question, has a plan ready, or a connector needs your input.
- **Stays away while you use Claude.** It shows only while another program is in front, and goes as soon as you are back.
- **Click it** to open that session, or close it with the ✕.
- **With the [overlay](../game-overlay)** it also shows the overlay's keys. They open the chat it tells you about, for five minutes after a finished reply and for as long as Claude waits, unless you have been in Claude since.
- **Settings:** the corner of the screen (top right by default), how long it stays, how transparent it is, and the sound with its volume. A **Test** button shows a popup with your settings, and so does each change.

It says nothing when you stop a reply yourself.

## Settings

With the [toolbar](../mod-dock), click its gear, then **Notifications**. Without it, type these into the message box:

- `/notifications` shows all settings.
- `/notifications volume` shows the choices for one.
- `/notifications volume 50` or `/notifications position top left` changes one.
- `/notifications test` shows a popup with your settings.

## Install

**With the [toolbar](../mod-dock)** (recommended, not required), click its bell. That turns it on or off in all your projects.

**Without the toolbar:**

```
claude plugin install notifications --marketplace aphantasia-dev/dock-mods
```

## Good to know

- Windows only. On macOS and Linux it does nothing.
- Claude has a banner of its own for finished tasks, so you would be told twice. If it is on, the mod asks once whether to turn it off, which we recommend: the button writes the request into the message box, and Claude does it when you send it. You can also do it yourself: **Task complete notifications** in Claude's settings under Notifications.
- It sends nothing anywhere. The popup is a short PowerShell script in `hooks/popup.ps1`.
