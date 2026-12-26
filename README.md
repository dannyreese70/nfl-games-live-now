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
`index.html`, `styles.css`, `app.js`, `site-config.json`, `favicon.svg`, `sitemap.xml`, `robots.txt`, `llms.txt`.

## License
[MIT](LICENSE)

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
