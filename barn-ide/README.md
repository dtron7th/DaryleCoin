# Barn IDE

An open source code editor for Android tablets (and any browser). Plain HTML/CSS/JS, no build step.

## Run it
- **On your PC:** open `barn-ide/index.html` with Live Server (port 5500), e.g. http://127.0.0.1:5500/barn-ide/
- **On your tablet:** push this folder to the DaryleCoin repo, then open https://sozin-x.com/barn-ide/ in Chrome
  and choose ⋮ → **Install app** (or **Add to Home screen**). It then opens full screen like a normal app.

## What's inside
| File | What it does |
|---|---|
| `index.html` | Workbench layout: menu bar, command search, activity bar, sidebar, tabs, editor, panel, agent panes, status bar |
| `css/barn.css` | Dark theme, touch sizing, tablet drawers |
| `js/app.js` | Projects, explorer, tabs, Monaco editor, search, source control, preview, menus, command palette, settings |
| `js/agent.js` | Devin-style agent session panes (Normal / Ultra, split panes, Resume, +/− line counts) |
| `js/github.js` | Clone, pull, commit & push through the GitHub REST API |
| `js/terminal.js` | Built-in project shell (`ls`, `cat`, `git status`, `git commit -m`, `preview`, `js`…) |
| `js/preview.js`, `sw.js` | Service worker: offline app shell + live preview server for project files |

## Accounts
Open **Settings** (gear, bottom-left):
- **GitHub token** — fine-grained personal access token with *Contents: Read and write* on your repos. Needed to push.
- **Anthropic API key** — powers Barn Agent (billed to your Anthropic account). Model names are editable in Settings.

Keys are stored in the browser on that device only.

## Credits
Editor engine: Monaco Editor (MIT). Icons: Codicons (CC BY 4.0). ZIP: JSZip (MIT).
