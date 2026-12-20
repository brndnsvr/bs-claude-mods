# bs-claude-mods

Mods for the Claude desktop app, packaged as a Claude Code plugin marketplace.

| Mod | What it does |
|---|---|
| `nord-theme` | Flat Nord palette (dark): Polar Night surfaces, Snow Storm text, Frost accents, Nord code highlighting |

## Install

At the prompt of a Claude Code session:

```text
/plugin install nord-theme --marketplace brndnsvr/bs-claude-mods
```

Answer `y` to add the marketplace, then pick a scope (`user` applies it to every session).

Or from a shell:

```bash
claude plugin marketplace add brndnsvr/bs-claude-mods && claude plugin install nord-theme@bss-mods --scope user
```

## nord-theme

- Applies itself when each session starts. A session that was already open picks it up after `/reload-plugins`.
- `/nord` re-applies it; `/nord off` clears it for the current session.
- Dark only: it draws dark even when the app is set to light.
- Styles the desktop and mobile apps; a terminal session is unchanged.

## License

MIT
