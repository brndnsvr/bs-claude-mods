# bs-claude-mods

Mods for the Claude desktop app, packaged as a Claude Code plugin marketplace.

| Mod | What it does |
|---|---|
| `nord-theme` | Flat Nord palette (dark): Polar Night surfaces, Snow Storm text, Frost accents, Nord code highlighting |
| `agent-sidebar` | Right sidebar: workspace, agent with context and tools, and a live animated map of subagents |

## Install

At the prompt of a Claude Code session:

```text
/plugin install nord-theme --marketplace brndnsvr/bs-claude-mods
```

Swap in `agent-sidebar` for the sidebar. Answer `y` to add the marketplace, then pick a scope (`user` applies it to every session).

Or from a shell:

```bash
claude plugin marketplace add brndnsvr/bs-claude-mods && claude plugin install nord-theme@bss-mods --scope user
```

## nord-theme

- Applies itself when each session starts. A session that was already open picks it up after `/reload-plugins`.
- `/nord` re-applies it; `/nord off` clears it for the current session.
- Dark only: it draws dark even when the app is set to light.
- Styles the desktop and mobile apps; a terminal session is unchanged.

## agent-sidebar

- Opens a "Sidebar" pane when each session starts; `/sidebar` reopens it.
- Cards: Workspace (repo, branch, git state, turns), Agent (state, model, effort, context, tool calls, last tool) and Agents.
- Context is measured against the window the session compacts at: a set auto-compact window when there is one, otherwise the model's own.
- Agents shows the main agent and every subagent as a tree. While a subagent works, data pulses along its link; finished and idle agents stay on the map, dimmed. A finished agent fades after 3 minutes and leaves the map after 4.
- The map is a top-down tree in a wide pane and an indented list in a narrow one. A minimized pane is one status line.
- Desktop, editor and mobile apps draw the animated map; a terminal draws the same tree as text.
- Colors follow your theme: a theme mod's palette (such as `nord-theme`) or the app's light or dark mode on desktop, your terminal theme in a terminal.

## License

MIT
