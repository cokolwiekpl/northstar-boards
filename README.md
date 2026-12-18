# Northstar Boards

**A calm, fast kanban board for one person, on your own server.**

Boards, lists and cards, with everything a personal planner needs and nothing it doesn't: no accounts, no teams, no notifications, no subscription. One Docker container, one SQLite file, one password. In English and Polish.

- [Part 1: The app](#part-1-the-app)
  - [Why Northstar](#why-northstar)
  - [Feature guide](#feature-guide)
  - [Keyboard shortcuts](#keyboard-shortcuts)
- [Part 2: Deployment](#part-2-deployment)
  - [Variables](#variables)
  - [Deploying with Portainer](#deploying-with-portainer)
  - [Deploying from the command line](#deploying-from-the-command-line)
  - [Data and backups](#data-and-backups)
  - [Changing the password](#changing-the-password)
  - [Attachments](#attachments)
  - [Local development](#local-development)
  - [Structure](#structure)

---

## Part 1: The app

### Why Northstar

Most kanban tools are built for teams: invitations, permissions, notifications, activity feeds. Northstar is built for one person who wants to see their work at a glance and get on with it.

**Your whole week on one screen.** The **Today** view gathers what is overdue, due today and in progress from every board. **All lists** lays out the lists of every board side by side, and you can drag a card straight from one board to another.

**Dates that tell you something.** Give a card a due date, or a range from a start date to a due date, and its colour shows where it stands: red when overdue, yellow on the day, blue while it is in progress, grey when it can wait. The calendar picker works with the mouse and the keyboard alike.

**Delete without fear.** Cards and lists disappear at once, without an “Are you sure?”, and come back with one click on Undo or `Ctrl+Z`. The server keeps them for another hour. “Delete completed” clears every finished card from a board in one go, and that can be undone too.

**Descriptions that double as checklists.** Write in Markdown, with a small formatting toolbar. Lines like `- [ ] task` become checkboxes you can tick right in the preview, and the card shows your progress, e.g. 2/5.

**Attachments the quick way.** Drop a file onto a card or paste a screenshot with `Ctrl+V`. Images, PDFs and text files open right in the browser.

**Duplicate anything.** A card, a list or a whole board, attachments included. Keep a template board for recurring projects and copy it when you need it.

**Keyboard first, phone friendly.** `/` to search, `N` for a new card, `Esc` to close, `?` for help. On a phone, add it to the home screen like an app; press and hold to drag or to open a card's menu.

**Instant and forgiving.** Every change shows up immediately and is saved in the background; if a save fails, the board restores its state from the server. Use it on several devices: when you come back to a window, it picks up changes made elsewhere.

**Search that ignores accents.** “zolty” finds “Żółty”. One click hides completed cards.

**Light or dark, English or Polish.** It follows your system theme and browser language, or you choose your own.

**Self-hosting without the chores.** One container, one SQLite file in a volume, two runtime dependencies and no separate database server. Daily backups are built in, Portainer shows the container's health, and the Cloudflare tunnel variant needs no open ports on your server. The session lives in an `HttpOnly` cookie, failed logins are rate-limited, and you can log out every device at once.

### Feature guide

- **Card:** click to open a window with the description (Markdown), attachments, due date and label. A card with a due date (the “Due” field) can also get a start date (“From”), which turns the due date into the end of a range. The circle on the right marks the card as complete.
- **Card menu:** right-click, or press and hold on a phone. From here you can, among other things, set a due date and move the card to another board: choose the board, then the list (the card goes to the end of it).
- **Drag and drop:** cards and lists on a board, board tiles on the home page. On a phone, after a short press and hold.
- **List and board menus:** the ⋯ button in a list header (sort by due date, collapse to a narrow strip, duplicate, delete) and on the board bar (duplicate, delete).
- **Duplicating:** cards, lists and whole boards; the copy gets a “(copy)” suffix and its own copies of the attachments.
- **Deleting cards and lists:** no confirmation; an “Undo” button stays at the bottom of the screen for a few seconds. The server keeps deleted items for another hour. Deleting a board requires confirmation and cannot be undone.
- **Settings:** the ⋯ button on the boards page: theme (system, light, dark), language (English, Polish), log out, and log out on all devices.
- **Language:** on first visit the app follows the browser language (Polish for Polish browsers, English otherwise). You can switch it on the login screen or in Settings; the choice is remembered in the browser.
- **Task lists:** `- [ ] task` lines in a description can be ticked off in the preview, and the card shows a counter, e.g. 2/5.
- **Attachments:** the button, dragging a file onto the card window, or pasting an image from the clipboard (Ctrl+V).
- **Filters:** the “Search” field (title and description, accent-insensitive) and “Hide completed”. Next to them is “Delete completed”, which removes all completed cards from the board at once (with undo).
- **Today:** a list of incomplete cards from all boards: overdue, due today, and in progress (today is within their date range).
- **Due date colours:** red when overdue, yellow on the due date, blue while today is within the range before the due date, grey otherwise.
- **All lists:** the lists of every board side by side, grouped by board, and you work with them as on a board: drag cards (also to a list on another board) and lists (within their board), open cards, use the card and list menus, add lists and cards, search and hide completed cards. While searching, only lists with matching cards are shown. Board actions (rename, duplicate, delete, delete completed) are on the board page; the board name above its lists leads there.
- **Multiple devices:** when you return to the window, the app fetches changes made elsewhere.
- **Phone:** you can add the app to the home screen from the browser menu (“Add to Home screen” / “Install”).

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `/` | Search |
| `N` | New card in the list under the cursor (or the first one) |
| `Ctrl+Z` | Undo a deletion while the message is visible |
| `Ctrl+V` | Paste an image from the clipboard into the open card |
| `Esc` | Close a window or menu, or clear the search |
| `?` | Show the list of shortcuts (also the “?” button in the bottom-right corner) |

---

## Part 2: Deployment

You need a server with Docker, and either a domain connected to Cloudflare (for the tunnel) or a reverse proxy with HTTPS. Portainer is optional: the app can be deployed from the command line just as well.

### Variables

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `APP_PASSWORD` | yes | — | App password, at least 8 characters. Ideally long and random. |
| `TUNNEL_TOKEN` | with the tunnel variant | — | Cloudflare tunnel token. |
| `BIND` | no | `127.0.0.1:3000` | Address and port the app is exposed on on the server (variant without the tunnel only). |
| `MAX_UPLOAD_MB` | no | `25` | Maximum size of a single attachment. |
| `BACKUP_KEEP` | no | `7` | How many daily database backups to keep; `0` disables backups. |

### Deploying with Portainer

1. Push the project to a git repository (GitHub, GitLab, Gitea…).
2. In Portainer: **Stacks → Add stack → Repository**.
3. Fill in:
   - **Name:** `northstar`
   - **Repository URL:** the repository address
   - **Repository reference:** `refs/heads/main`
   - **Compose path:** `docker-compose.tunnel.yml` (with a Cloudflare tunnel, recommended) or `docker-compose.yml` (your own reverse proxy)
   - for a private repository, enable **Authentication** and enter a username and an access token with read permission
4. Under **Environment variables** add `APP_PASSWORD` and `TUNNEL_TOKEN` (tunnel variant) or optionally `BIND` (proxy variant).
5. **Deploy the stack.** Portainer pulls the repository and builds the image on the server; the first build takes a minute or two.

To update after changes in the repository: open the stack and choose **Pull and redeploy**. The data stays, because it lives in a volume.

#### Internet access: Cloudflare tunnel

`docker-compose.tunnel.yml` runs a `cloudflared` container next to the app. The app then exposes no port on the server, and Cloudflare provides HTTPS. You need a domain connected to Cloudflare; the free plan is enough.

One-time setup in the Cloudflare dashboard (item names may differ slightly):

1. **Zero Trust → Networks → Tunnels → Create a tunnel**, type **Cloudflared**, any name.
2. On the installation screen choose **Docker**. In the command shown, the long string after `--token` is the value for `TUNNEL_TOKEN`. Do not run the command itself; the container starts from the stack.
3. In the **Public Hostname** tab add an address:
   - **Subdomain / Domain:** e.g. `boards` and your domain
   - **Type:** `HTTP`
   - **URL:** `northstar:3000`
4. Deploy the stack with `TUNNEL_TOKEN` in the variables. After a moment the tunnel shows as **Healthy** in the dashboard, and the app is available at the chosen address.

Treat the token like a password: whoever has it can attach their own service to your tunnel. Cloudflare's free plan allows requests of up to 100 MB, which limits the largest possible attachment.

For extra protection you can add Cloudflare login (e.g. with an email code) in front of the app's password screen under **Zero Trust → Access → Applications**.

#### Internet access: your own reverse proxy

The `docker-compose.yml` variant. The app speaks plain HTTP, so it needs a reverse proxy with HTTPS in front of it. Without one, the password and session cookie would travel over the network in plain text.

- **Proxy on the server itself (e.g. Caddy, nginx):** keep the default `BIND` and route traffic to `127.0.0.1:3000`. An example for Caddy, which obtains the certificate itself:

  ```
  boards.yourdomain.com {
      reverse_proxy 127.0.0.1:3000
  }
  ```

- **Proxy in a container (e.g. Nginx Proxy Manager, Traefik):** the proxy container cannot see the server's `127.0.0.1`. Set `BIND` to an address where the proxy can reach the app (e.g. `172.17.0.1:3000`, the Docker bridge address) and point the proxy to it. Avoid `0.0.0.0:3000`: the port would then be open to the world, bypassing HTTPS, and ports published by Docker bypass the `ufw` firewall.

### Deploying from the command line

```bash
cp .env.example .env
nano .env                      # set APP_PASSWORD
docker compose up -d
```

To update: `git pull && docker compose up -d`.

Tunnel variant: add `TUNNEL_TOKEN` to `.env` and add `-f docker-compose.tunnel.yml` to every command, e.g. `docker compose -f docker-compose.tunnel.yml up -d`.

### Data and backups

All data lives in the `northstar-data` volume (shown in Portainer as `<stack name>_northstar-data`): the `northstar.db` database and the `files/` directory with attachments.

Once a day the server saves a copy of the database to `backups/` in the same volume and keeps the last seven. This protects against accidental data deletion or database corruption, but not against losing the disk or the volume, and it does not include attachment files. So it is worth copying the whole directory off the server from time to time:

```bash
docker cp $(docker ps -qf name=northstar):/data ./backup-$(date +%F)
```

To restore: stop the stack, copy the directory back (`docker cp ./backup-YYYY-MM-DD/. <container>:/data`), start the stack. To go back to one of the daily backups, replace `northstar.db` with the chosen file from `backups/`.

Removing the stack in Portainer does not delete the volume unless you choose to remove volumes.

### Changing the password

Change `APP_PASSWORD` in the stack variables (or in `.env`) and redeploy. Changing the password logs out all devices.

### Attachments

Images, PDFs and text files open in the browser; other types are downloaded. If you raise `MAX_UPLOAD_MB`, also check the request size limit in your proxy (nginx allows only 1 MB by default: `client_max_body_size`).

### Local development

Requires Node.js 24.

```bash
npm install
APP_PASSWORD=some-password npm run server   # API on port 3000
npm run dev                                 # interface with live reload
npm test                                    # API tests on a temporary database
```

### Structure

- `server/` — Hono server: API, login, SQLite database (the built-in `node:sqlite` module), attachment files on disk.
- `src/` — interface: React, Zustand, dnd-kit, marked.
- `src/locales/` — interface texts: `en.ts` defines the set of keys, `pl.ts` must provide the same ones (TypeScript checks this). To add a language, add a file there and register it in `src/i18n.ts`.
- The order of lists and cards is a `position` number; moving an item changes only its own record.
- Login: password from the `APP_PASSWORD` variable, session in an `HttpOnly` cookie valid for 30 days, limit of 20 failed attempts per 15 minutes.
