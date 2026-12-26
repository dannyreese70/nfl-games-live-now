# NFL Games Live Now

Also known as Every NFL Live Games. Live NFL scores, the NFL scoreboard today, NFL past scores, free official highlights, and where to watch NFL games live.

Live site: **https://dannyreese70.github.io/nfl-games-live-now/**

A free, 100% legal, open-source NFL fan site: live scores and game tracker, week-by-week past scores, official NFL YouTube highlights and recaps, and one-click official "Where to Watch Live" links. No visitor signup needed. No build step.

## Features
- Live NFL scoreboard from ESPN's public NFL scoreboard JSON, auto-refreshing every 60 seconds (toggle + manual refresh).
- Filters: All Games, Live Now, Upcoming, Final.
- Past Scores selector: season, season type (preseason / regular season / postseason), and week (Week 1–18, Wild Card, Divisional, Conference Championships, Super Bowl).
- Official highlights gallery with an on-site privacy-enhanced YouTube player.
- Where to Watch Live modal per game with official networks, free over-the-air local TV note (CBS/FOX/NBC/ABC), and official watch links.
- Admin Sign-In in the top header for the site admin, with an Admin Panel to edit the announcement banner, Featured Game of the Week, custom official YouTube highlights, and custom links. Saves instantly in the browser, with a Change Admin Password option, and optional GitHub sync of `site-config.json`.

## Legal
This project never hosts, embeds, or links to unauthorized or pirated streams. Every watch link points to an official broadcaster or the NFL.

## Editing
- Content defaults live in [`site-config.json`](site-config.json). Edit it directly on GitHub or through the Admin Panel's GitHub sync.
- The admin sign-in stores only a salt and a SHA-256 hash. It gates the panel in the browser only; it is not server-side security.

## Files
`index.html`, `styles.css`, `app.js`, `site-config.json`, `favicon.svg`, `sitemap.xml`, `robots.txt`, `llms.txt`, `scripts/update-site-config.mjs`, `.github/workflows/daily-auto-update.yml`.

## License
[MIT](LICENSE)

## Free daily auto-update (GitHub Actions)

The site keeps itself fresh at $0:

- **In the browser:** live scores, the NFL scoreboard, and the Game of the Week card refresh from ESPN's public scoreboard every 60 seconds.
- **Once a day:** the workflow [`.github/workflows/daily-auto-update.yml`](.github/workflows/daily-auto-update.yml) runs at 13:00 UTC (7:00 AM Central Standard Time, 8:00 AM Central Daylight Time). You can also start it by hand from the **Actions** tab with **Daily Auto-Update → Run workflow**.
- It runs [`scripts/update-site-config.mjs`](scripts/update-site-config.mjs), which uses only built-in Node.js features (no packages to install). It:
  1. Pulls the latest 6 official NFL YouTube highlights/recaps from the official NFL YouTube RSS feed, preferring regular highlight and game videos over Shorts.
  2. Picks the Game of the Week from ESPN's public NFL scoreboard: a live game first, then the next prime-time or national game, then the next scheduled game.
  3. Writes `highlights`, `featuredGame` and `lastAutoUpdated` to `site-config.json`, and commits to `main` only when something changed.
- It **never** changes the admin password salt/hash (`adminAuth`), the announcement banner, custom links, or a Game of the Week that the admin pinned.
- If the YouTube feed or ESPN is unreachable, it keeps the existing content.
- The page footer shows when the highlights and Game of the Week were last auto-updated, in the visitor's local time.

### Game of the Week: automatic or pinned
In **Admin Panel → Featured Game of the Week**, the checkbox **"Auto-update from live ESPN scoreboard (uncheck to pin custom)"** is on by default. Uncheck it to pin your own Game of the Week; the daily update and the live card will then leave it alone. Check it again to go back to automatic.

### If you fork or transfer this repo
The workflow asks for `permissions: contents: write`, so it can commit in the new repository too. After a fork or transfer:
1. Open the **Actions** tab and click **I understand my workflows, go ahead and enable them** (GitHub turns scheduled workflows off in forks until you do this).
2. Make sure **Settings → Actions → General → Workflow permissions** allows **Read and write permissions**.
3. Optionally run **Daily Auto-Update** once by hand to confirm it works.

GitHub may pause scheduled workflows in a public repo after 60 days without repository activity. If that happens, re-enable the workflow in the Actions tab.

## Devon owns this site

NFL Games Live Now is Devon's own standalone site. Devon owns 100% of the code and can keep it free forever on GitHub Pages ($0).

### Move it to your own GitHub account anytime

**Option A — Accept a repository transfer (keeps the history):**
1. The current owner opens the repo on GitHub, goes to **Settings → General → Danger Zone → Transfer ownership**, and enters Devon's GitHub username.
2. Devon accepts the transfer from the email or notification GitHub sends.
3. In the transferred repo, open **Settings → Pages** and make sure Pages is publishing from branch `main`, folder `/ (root)`.
4. The site will then live at `https://<devon-github-username>.github.io/nfl-games-live-now/`.

**Option B — Fork it:**
1. Devon signs in to his own free GitHub account and clicks **Fork** on this repo.
2. In the fork, open **Settings → Pages**, set Source to **Deploy from a branch**, branch `main`, folder `/ (root)`, and click **Save**.

### After moving
- In **Devon's Admin Panel → GitHub Sync**, change the **GitHub repository (owner/repo)** field to the new `owner/repo` so publishing updates the new repo.
- Update the site address in `sitemap.xml`, `robots.txt`, `llms.txt`, and the canonical / Open Graph URLs in `index.html`.
- The Google Search Console verification tag in `index.html` belongs to the current `dannyreese70.github.io` host so the site can be indexed now. After moving to your own account, replace it with your own Google Search Console verification tag (or remove it).
- Change the starter admin password in **Admin Panel → Change Admin Password**, then publish with GitHub Sync.
