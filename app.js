/* NFL Games Live Now — no build step. Scores: ESPN public NFL scoreboard JSON. Highlights: official NFL YouTube embeds. */
(function () {
  "use strict";

  var ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
  // Same public ESPN scoreboard JSON on ESPN's alternate host, used only if the primary host fails.
  var ESPN_ALT = "https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
  var REPO = "dannyreese70/nfl-games-live-now";
  var LS_KEY = "enlg_admin_config_v1";
  var SESSION_KEY = "enlg_admin_session";
  var TOKEN_KEY = "enlg_gh_token_session";
  var AUTH_KEY = "enlg_admin_auth_v1";
  var REPO_KEY = "enlg_gh_repo_v1";
  var REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
  var REFRESH_MS = 60000;

  // Admin sign-in: only a salt and SHA-256(salt + ":" + password) are stored here. No plaintext password.
  var ADMIN_AUTH = {
    username: "devon",
    salt: "a52662c88117e66611d728b5b5af14fb",
    hash: "0045022b7a8008cf3de2f9ce60b80e897f836e5188c47ad0144dc12aaf25d934"
  };

  var DEFAULT_CONFIG = {
    announcement: { enabled: true, text: "Welcome to NFL Games Live Now! Live scores, official NFL highlights, and official legal ways to watch every game." },
    featuredGame: { title: "Game of the Week", matchup: "", note: "", watchUrl: "https://www.nfl.com/schedules/" },
    highlights: [],
    customLinks: []
  };

  var state = {
    baseConfig: null,
    config: null,
    events: [],
    filter: "all",
    selection: null, // null = current week
    autoRefresh: true,
    timer: null,
    countdown: 60,
    tick: null,
    lastUpdated: null,
    loading: false,
    lastFocus: null
  };

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeHttps(url, fallback) {
    try {
      var u = new URL(String(url || "").trim());
      if (u.protocol === "https:") return u.href;
    } catch (e) {}
    return fallback || "";
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------------- Admin password (salted SHA-256 only) ---------------- */
  function validAuth(a) {
    return !!(a && typeof a.salt === "string" && /^[0-9a-f]{16,64}$/i.test(a.salt) && typeof a.hash === "string" && /^[0-9a-f]{64}$/i.test(a.hash));
  }

  function readLocalAuth() {
    try {
      var a = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
      return validAuth(a) ? a : null;
    } catch (e) { return null; }
  }

  // Newest change wins: a password changed in this browser vs. one published in site-config.json.
  function activeAuth() {
    var local = readLocalAuth();
    var published = state.baseConfig && validAuth(state.baseConfig.adminAuth) ? state.baseConfig.adminAuth : null;
    if (local && published) {
      var lt = Date.parse(local.updatedAt || "") || 0;
      var pt = Date.parse(published.updatedAt || "") || 0;
      return pt > lt ? published : local;
    }
    if (local) return local;
    if (published) return published;
    return ADMIN_AUTH;
  }

  function defaultRepo() {
    var r = state.baseConfig && state.baseConfig.githubRepo;
    return (typeof r === "string" && REPO_RE.test(r)) ? r : REPO;
  }

  function currentRepo() {
    try {
      var r = localStorage.getItem(REPO_KEY);
      if (r && REPO_RE.test(r)) return r;
    } catch (e) {}
    return defaultRepo();
  }

  function updateRepoLinks(repo) {
    var a = $("admRepoLink"), b = $("admRepoEditLink");
    if (a) a.href = "https://github.com/" + repo;
    if (b) b.href = "https://github.com/" + repo + "/edit/main/site-config.json";
  }

  function randomSalt() {
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }

  /* ---------------- Config ---------------- */
  function readOverrides() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function mergeConfig(base, over) {
    var out = clone(base);
    if (!over || typeof over !== "object") return out;
    if (over.announcement) out.announcement = Object.assign({}, out.announcement, over.announcement);
    if (over.featuredGame) out.featuredGame = Object.assign({}, out.featuredGame, over.featuredGame);
    if (Array.isArray(over.highlights)) out.highlights = over.highlights;
    if (Array.isArray(over.customLinks)) out.customLinks = over.customLinks;
    if (typeof over.lastAutoUpdated === "string") out.lastAutoUpdated = over.lastAutoUpdated;
    if (typeof over.githubRepo === "string") out.githubRepo = over.githubRepo;
    if (validAuth(over.adminAuth)) out.adminAuth = { username: "devon", salt: over.adminAuth.salt, hash: over.adminAuth.hash, updatedAt: over.adminAuth.updatedAt || "" };
    return out;
  }

  function loadConfig() {
    return fetch("site-config.json", { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error("config " + r.status); return r.json(); })
      .catch(function () { return {}; })
      .then(function (remote) {
        state.baseConfig = mergeConfig(DEFAULT_CONFIG, remote);
        state.config = mergeConfig(state.baseConfig, readOverrides());
        renderConfig();
      });
  }

  function renderLastAutoUpdated(iso) {
    var el = $("lastAutoUpdated");
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) { el.hidden = true; return; }
    el.textContent = "Highlights & Game of the Week last auto-updated: " + d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) + " · scores refresh every 60 seconds";
    el.hidden = false;
  }

  /* ---- Game of the Week: live client-side auto-update from ESPN (unless pinned by admin) ---- */
  var featuredCurrentEvents = null;
  var PRIME_NET = /nbc|espn|\babc\b|prime|amazon|nfl\s*net|netflix/i;

  function isNightKickoff(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return false;
    var h = Number(d.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }));
    return h >= 19 || h < 2;
  }

  function chooseFeaturedGame(events) {
    var list = (events || []).map(function (ev) {
      var comp = (ev.competitions && ev.competitions[0]) || {};
      return { ev: ev, comp: comp, st: gameState(ev), nets: broadcastNames(comp), time: Date.parse(ev.date) || 0 };
    });
    var live = list.filter(function (g) { return g.st === "in"; }).sort(function (a, b) { return a.time - b.time; });
    if (live.length) {
      return live.filter(function (g) { return g.nets.some(function (n) { return PRIME_NET.test(n); }); })[0] || live[0];
    }
    var up = list.filter(function (g) { return g.st === "pre"; }).sort(function (a, b) { return a.time - b.time; });
    if (!up.length) return null;
    var soonest = up[0].time;
    var win = up.filter(function (g) { return g.time - soonest <= 6 * 24 * 3600 * 1000; });
    var prime = win.filter(function (g) { return g.nets.some(function (n) { return PRIME_NET.test(n); }) && isNightKickoff(g.ev.date); });
    if (prime.length) return prime[0];
    return win.filter(function (g) { return g.nets.some(function (n) { return PRIME_NET.test(n); }); })[0] || up[0];
  }

  function featuredIsPinned() {
    var f = state.config && state.config.featuredGame;
    return !!(f && f.pinnedByAdmin === true);
  }

  function officialWatchFor(nets) {
    var resolved = resolveNetworks(nets);
    for (var i = 0; i < resolved.length; i++) {
      if (resolved[i].links && resolved[i].links.length && resolved[i].key !== "other") return resolved[i].links[0][1];
    }
    return "https://www.nfl.com/schedules/";
  }

  function updateFeaturedLive() {
    var liveEl = $("featuredLive"), whereBtn = $("featuredWhereBtn"), srcEl = $("featuredSource");
    if (featuredIsPinned() || !featuredCurrentEvents) {
      if (featuredIsPinned()) {
        liveEl.hidden = true; whereBtn.hidden = true; srcEl.hidden = true;
        var f = state.config.featuredGame || {};
        $("featuredMatchup").textContent = f.matchup || "Check this week's biggest NFL matchup";
        $("featuredNote").textContent = f.note || "";
        $("featuredWatch").href = safeHttps(f.watchUrl, "https://www.nfl.com/schedules/");
      }
      return;
    }
    var g = chooseFeaturedGame(featuredCurrentEvents);
    if (!g) return;
    var away = teamInfo(g.comp, "away"), home = teamInfo(g.comp, "home");
    $("featuredMatchup").textContent = away.name + " at " + home.name;
    var ota = resolveNetworks(g.nets).some(function (n) { return n.ota; });
    var note = g.st === "in" ? "Live now" : localKickoff(g.ev.date);
    if (g.nets.length) note += " · " + g.nets.join(" / ");
    if (ota) note += " — free over the air in local markets";
    $("featuredNote").textContent = note;
    $("featuredWatch").href = officialWatchFor(g.nets);
    if (g.st === "in") {
      liveEl.textContent = away.abbr + " " + (away.score || 0) + " – " + home.abbr + " " + (home.score || 0) + " · " + statusText(g.ev);
      liveEl.classList.add("is-live");
      liveEl.hidden = false;
    } else {
      liveEl.hidden = true;
    }
    whereBtn.hidden = false;
    whereBtn.setAttribute("data-featured-watch", String(g.ev.id));
    srcEl.hidden = false;
    state.featuredEventId = String(g.ev.id);
  }

  function loadFeaturedCurrent() {
    return getJson(ESPN)
      .catch(function () { return getJson(ESPN_ALT); })
      .then(function (data) { featuredCurrentEvents = data.events; updateFeaturedLive(); })
      .catch(function () { /* keep the saved Game of the Week from site-config.json */ });
  }

  function renderConfig() {
    var c = state.config || DEFAULT_CONFIG;
    var banner = $("announceBanner");
    var ann = c.announcement || {};
    if (ann.enabled && ann.text) {
      $("announceText").textContent = ann.text;
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
    var f = c.featuredGame || {};
    $("featuredTitle").textContent = f.title || "Game of the Week";
    $("featuredMatchup").textContent = f.matchup || "Check this week's biggest NFL matchup";
    $("featuredNote").textContent = f.note || "";
    $("featuredWatch").href = safeHttps(f.watchUrl, "https://www.nfl.com/schedules/");
    renderLastAutoUpdated(c.lastAutoUpdated);
    updateFeaturedLive();

    var grid = $("highlightsGrid");
    var hls = (c.highlights || []).filter(function (h) { return h && /^[A-Za-z0-9_-]{11}$/.test(h.id); });
    if (!hls.length) {
      grid.innerHTML = '<p class="muted">No highlights added yet. Visit the <a href="https://www.youtube.com/@NFL" target="_blank" rel="noopener noreferrer">official NFL YouTube channel</a>.</p>';
    } else {
      grid.innerHTML = hls.map(function (h) {
        return '<button class="hl-card" type="button" data-video="' + esc(h.id) + '" data-title="' + esc(h.title || "Official NFL Highlight") + '" aria-label="Play ' + esc(h.title || "official NFL highlight") + '">' +
          '<div class="hl-thumb"><img loading="lazy" src="https://i.ytimg.com/vi/' + esc(h.id) + '/hqdefault.jpg" alt=""><div class="hl-play"><span></span></div></div>' +
          '<div class="hl-body">' + (h.tag ? '<span class="badge">' + esc(h.tag) + "</span>" : "") + "<h3>" + esc(h.title || "Official NFL Highlight") + "</h3></div></button>";
      }).join("");
    }

    var links = (c.customLinks || []).filter(function (l) { return l && safeHttps(l.url); });
    var block = $("customLinksBlock");
    if (links.length) {
      $("customLinksGrid").innerHTML = links.map(function (l) {
        return '<div class="link-card"><a href="' + esc(safeHttps(l.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label || l.url) + "</a>" +
          (l.description ? '<p class="muted">' + esc(l.description) + "</p>" : "") + "</div>";
      }).join("");
      block.hidden = false;
    } else {
      block.hidden = true;
    }
  }

  /* ---------------- Networks ---------------- */
  var NETWORKS = [
    { key: "cbs", match: /\bcbs\b/i, name: "CBS", ota: true, links: [["CBS Sports NFL", "https://www.cbssports.com/nfl/"], ["Paramount+ (NFL on CBS)", "https://www.paramountplus.com/shows/nfl-on-cbs/"]] },
    { key: "fox", match: /\bfox\b/i, name: "FOX", ota: true, links: [["FOX Sports NFL", "https://www.foxsports.com/nfl"]] },
    { key: "nbc", match: /\bnbc\b/i, name: "NBC", ota: true, links: [["NBC Sports NFL", "https://www.nbcsports.com/nfl"], ["Peacock NFL", "https://www.peacocktv.com/sports/nfl"]] },
    { key: "abc", match: /\babc\b/i, name: "ABC", ota: true, links: [["ESPN / ABC NFL", "https://www.espn.com/nfl/"]] },
    { key: "espn", match: /espn/i, name: "ESPN", ota: false, links: [["ESPN NFL", "https://www.espn.com/nfl/"]] },
    { key: "prime", match: /prime|amazon/i, name: "Prime Video", ota: false, links: [["Prime Video Sports", "https://www.amazon.com/gp/video/sports"]] },
    { key: "nflnet", match: /nfl\s*net/i, name: "NFL Network", ota: false, links: [["Watch NFL Network", "https://www.nfl.com/network/watch/"], ["NFL+", "https://www.nfl.com/plus/"]] },
    { key: "nflplus", match: /nfl\+/i, name: "NFL+", ota: false, links: [["NFL+", "https://www.nfl.com/plus/"]] },
    { key: "netflix", match: /netflix/i, name: "Netflix", ota: false, links: [["Netflix", "https://www.netflix.com/"]] },
    { key: "youtube", match: /youtube/i, name: "YouTube", ota: false, links: [["YouTube", "https://www.youtube.com/"]] },
    { key: "peacock", match: /peacock/i, name: "Peacock", ota: false, links: [["Peacock NFL", "https://www.peacocktv.com/sports/nfl"]] },
    { key: "paramount", match: /paramount/i, name: "Paramount+", ota: false, links: [["Paramount+", "https://www.paramountplus.com/shows/nfl-on-cbs/"]] }
  ];

  function broadcastNames(comp) {
    var names = [];
    (comp.broadcasts || []).forEach(function (b) { (b.names || []).forEach(function (n) { names.push(n); }); });
    if (!names.length) {
      (comp.geoBroadcasts || []).forEach(function (g) { if (g.media && g.media.shortName) names.push(g.media.shortName); });
    }
    var seen = {};
    return names.filter(function (n) { if (seen[n]) return false; seen[n] = 1; return true; });
  }

  function resolveNetworks(names) {
    var out = [];
    names.forEach(function (n) {
      var found = null;
      for (var i = 0; i < NETWORKS.length; i++) {
        if (NETWORKS[i].match.test(n)) { found = NETWORKS[i]; break; }
      }
      if (found) {
        if (out.indexOf(found) === -1) out.push(found);
      } else {
        out.push({ key: "other", name: n, ota: false, links: [["Official NFL Schedule", "https://www.nfl.com/schedules/"]] });
      }
    });
    return out;
  }

  /* ---------------- Scoreboard ---------------- */
  function teamInfo(comp, side) {
    var t = (comp.competitors || []).filter(function (c) { return c.homeAway === side; })[0] || {};
    var team = t.team || {};
    var rec = (t.records || []).filter(function (r) { return r.type === "total" || r.name === "overall"; })[0];
    return {
      abbr: team.abbreviation || "",
      name: team.displayName || team.name || "TBD",
      short: team.shortDisplayName || team.abbreviation || "",
      logo: team.logo || "",
      score: t.score,
      record: rec ? rec.summary : "",
      winner: !!t.winner
    };
  }

  function localKickoff(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function gameState(ev) {
    var st = (ev.status && ev.status.type) || {};
    return st.state || "pre";
  }

  function statusText(ev) {
    var st = (ev.status && ev.status.type) || {};
    if (st.state === "in") {
      var q = ev.status.period;
      var clock = ev.status.displayClock || "";
      if (/halftime/i.test(st.detail || "")) return "Halftime";
      var qLabel = q ? (q <= 4 ? "Q" + q : "OT" + (q > 5 ? q - 4 : "")) : "";
      return "LIVE " + qLabel + (clock ? " · " + clock : "");
    }
    if (st.state === "post") return st.shortDetail || "Final";
    if (st.name === "STATUS_POSTPONED" || st.name === "STATUS_CANCELED") return st.description || "Postponed";
    return localKickoff(ev.date) || st.shortDetail || "Scheduled";
  }

  function highlightsUrl(ev, away, home) {
    var season = (ev.season && ev.season.year) || "";
    var wk = (ev.week && ev.week.number) || "";
    var type = ev.season && ev.season.type;
    var wkText = type === 3 ? "playoffs" : (wk ? "Week " + wk : "");
    var q = "NFL official highlights " + away.name + " vs " + home.name + " " + wkText + " " + season;
    return "https://www.youtube.com/@NFL/search?query=" + encodeURIComponent(q.trim());
  }

  function renderGame(ev) {
    var comp = (ev.competitions && ev.competitions[0]) || {};
    var away = teamInfo(comp, "away");
    var home = teamInfo(comp, "home");
    var gs = gameState(ev);
    var names = broadcastNames(comp);
    var nets = resolveNetworks(names);
    var ota = nets.some(function (n) { return n.ota; });
    var showScore = gs !== "pre";
    var venue = comp.venue ? comp.venue.fullName + (comp.venue.address && comp.venue.address.city ? " · " + comp.venue.address.city + (comp.venue.address.state ? ", " + comp.venue.address.state : "") : "") : "";

    function row(t) {
      return '<div class="team-row' + (t.winner ? " winner" : "") + '">' +
        (t.logo ? '<img src="' + esc(t.logo) + '" alt="' + esc(t.name) + ' logo" loading="lazy" width="44" height="44">' : "<span></span>") +
        '<div class="team-name">' + esc(t.name) + (t.record ? "<small>" + esc(t.record) + "</small>" : "") + "</div>" +
        '<div class="team-score">' + (showScore && t.score != null ? esc(t.score) : "–") + "</div></div>";
    }

    var badges = names.map(function (n) { return '<span class="badge">' + esc(n) + "</span>"; }).join("");
    if (ota) badges += '<span class="badge badge-ota">Free Over-the-Air Local TV</span>';
    if (!names.length) badges = '<span class="badge">TV TBA</span>';

    return '<article class="game-card' + (gs === "in" ? " is-live" : "") + '" data-game="' + esc(ev.id) + '">' +
      '<div class="game-top"><span class="status ' + (gs === "in" ? "live" : gs === "post" ? "final" : "") + '">' + esc(statusText(ev)) + "</span>" +
      '<span class="muted">' + esc(ev.shortName || "") + "</span></div>" +
      row(away) + row(home) +
      '<div class="badges">' + badges + "</div>" +
      (venue ? '<div class="venue">' + esc(venue) + "</div>" : "") +
      '<div class="card-actions">' +
      '<button class="btn btn-watch" type="button" data-watch="' + esc(ev.id) + '">Where to Watch Live</button>' +
      '<a class="btn btn-hl" href="' + esc(highlightsUrl(ev, away, home)) + '" target="_blank" rel="noopener noreferrer">Watch Highlights / Recap</a>' +
      "</div></article>";
  }

  function renderGames() {
    var grid = $("gamesGrid");
    var box = $("scoreboardState");
    var evs = state.events;
    var counts = { all: evs.length, in: 0, pre: 0, post: 0 };
    evs.forEach(function (e) { var s = gameState(e); if (counts[s] != null) counts[s]++; });
    $("countAll").textContent = counts.all;
    $("countLive").textContent = counts.in;
    $("countUpcoming").textContent = counts.pre;
    $("countFinal").textContent = counts.post;
    $("liveDot").classList.toggle("on", counts.in > 0);

    var list = state.filter === "all" ? evs : evs.filter(function (e) { return gameState(e) === state.filter; });
    if (!evs.length) {
      grid.innerHTML = "";
      box.hidden = false;
      box.className = "state-box";
      box.innerHTML = "<p>No games are listed for this selection. Try another week or season.</p>";
      return;
    }
    if (!list.length) {
      grid.innerHTML = "";
      box.hidden = false;
      box.className = "state-box";
      box.innerHTML = "<p>No " + (state.filter === "in" ? "live" : state.filter === "pre" ? "upcoming" : "final") + " games in this selection right now.</p>";
      return;
    }
    box.hidden = true;
    grid.innerHTML = list.map(renderGame).join("");
  }

  function showError() {
    var box = $("scoreboardState");
    $("gamesGrid").innerHTML = "";
    box.hidden = false;
    box.className = "state-box error";
    box.innerHTML = "<p><strong>Scores are temporarily unavailable.</strong> ESPN's public scoreboard could not be reached. Check your connection and try again.</p>" +
      '<button class="btn btn-gold" type="button" id="retryBtn">Retry</button>';
    var rb = $("retryBtn");
    if (rb) rb.addEventListener("click", function () { loadScoreboard(); });
  }

  function seasonTypeName(t) {
    return t === 1 ? "Preseason" : t === 3 ? "Postseason" : "Regular Season";
  }

  function weekName(type, w) {
    if (type === 3) return { 1: "Wild Card", 2: "Divisional Round", 3: "Conference Championships", 5: "Super Bowl" }[w] || ("Postseason Week " + w);
    if (type === 1) return w === 1 ? "Hall of Fame Weekend" : "Preseason Week " + (w - 1);
    return "Week " + w;
  }

  function updateWeekLabel(data) {
    var season = data.season || {};
    var week = data.week || {};
    var y = season.year || "";
    var t = season.type || 2;
    var w = week.number || "";
    var label = y + " " + seasonTypeName(t) + (w ? " · " + weekName(t, w) : "");
    $("weekLabel").textContent = (state.selection ? "Showing: " : "Current: ") + label;
  }

  function buildUrl() {
    if (!state.selection) return ESPN;
    var s = state.selection;
    return ESPN + "?dates=" + encodeURIComponent(s.year) + "&seasontype=" + encodeURIComponent(s.type) + "&week=" + encodeURIComponent(s.week);
  }

  function getJson(u, ctrl) {
    var optsFetch = { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" };
    return fetch(u, optsFetch).then(function (r) {
      if (!r.ok) throw new Error("ESPN " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || !Array.isArray(j.events)) throw new Error("ESPN bad data");
      return j;
    });
  }

  function loadScoreboard(opts) {
    opts = opts || {};
    if (state.loading) return Promise.resolve();
    state.loading = true;
    if (!opts.silent && !state.events.length) {
      var box = $("scoreboardState");
      box.hidden = false;
      box.className = "state-box";
      box.innerHTML = "<p>Loading NFL scores…</p>";
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var to = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    var url = buildUrl();
    return getJson(url, ctrl)
      .catch(function () { return getJson(url.replace(ESPN, ESPN_ALT), ctrl); })
      .then(function (data) {
        state.events = Array.isArray(data.events) ? data.events : [];
        state.lastUpdated = new Date();
        updateWeekLabel(data);
        if (!state.selection && data.season && data.week) syncSelectorsToCurrent(data);
        renderGames();
        resetCountdown();
        if (!state.selection) { featuredCurrentEvents = state.events; updateFeaturedLive(); }
        else loadFeaturedCurrent();
      })
      .catch(function () {
        if (!opts.silent || !state.events.length) showError();
      })
      .then(function () {
        if (to) clearTimeout(to);
        state.loading = false;
      });
  }

  function syncSelectorsToCurrent(data) {
    var y = data.season && data.season.year;
    var t = data.season && data.season.type;
    var w = data.week && data.week.number;
    if (y && $("seasonSelect").querySelector('option[value="' + y + '"]')) $("seasonSelect").value = String(y);
    if (t) { $("seasonTypeSelect").value = String(t); fillWeeks(); }
    if (w && $("weekSelect").querySelector('option[value="' + w + '"]')) $("weekSelect").value = String(w);
  }

  /* ---------------- Selectors ---------------- */
  function fillSeasons() {
    var now = new Date();
    var y = now.getFullYear();
    // NFL season year rolls over in March
    var current = now.getMonth() < 2 ? y - 1 : y;
    var sel = $("seasonSelect");
    var html = "";
    for (var s = current; s >= 2015; s--) html += '<option value="' + s + '">' + s + "</option>";
    sel.innerHTML = html;
  }

  function fillWeeks() {
    var t = parseInt($("seasonTypeSelect").value, 10);
    var sel = $("weekSelect");
    var prev = sel.value;
    var html = "";
    if (t === 3) {
      [[1, "Wild Card"], [2, "Divisional"], [3, "Conference Championships"], [5, "Super Bowl"]].forEach(function (p) {
        html += '<option value="' + p[0] + '">' + p[1] + "</option>";
      });
    } else if (t === 1) {
      for (var p = 1; p <= 4; p++) html += '<option value="' + p + '">' + (p === 1 ? "Hall of Fame Weekend" : "Preseason Week " + (p - 1)) + "</option>";
    } else {
      for (var w = 1; w <= 18; w++) html += '<option value="' + w + '">Week ' + w + "</option>";
    }
    sel.innerHTML = html;
    if (prev && sel.querySelector('option[value="' + prev + '"]')) sel.value = prev;
  }

  /* ---------------- Auto refresh ---------------- */
  function resetCountdown() { state.countdown = REFRESH_MS / 1000; updateRefreshStatus(); }

  function updateRefreshStatus() {
    var el = $("refreshStatus");
    var stamp = state.lastUpdated ? " · Updated " + state.lastUpdated.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "";
    if (state.autoRefresh) el.textContent = "Auto-refresh on · next in " + state.countdown + "s" + stamp;
    else el.textContent = "Auto-refresh off" + stamp;
  }

  function startTicker() {
    if (state.tick) clearInterval(state.tick);
    state.tick = setInterval(function () {
      if (!state.autoRefresh) return;
      state.countdown--;
      if (state.countdown <= 0) {
        state.countdown = REFRESH_MS / 1000;
        if (!document.hidden) loadScoreboard({ silent: true });
      }
      updateRefreshStatus();
    }, 1000);
  }

  /* ---------------- Modals ---------------- */
  function openModal(m) {
    state.lastFocus = document.activeElement;
    m.hidden = false;
    document.body.style.overflow = "hidden";
    var c = m.querySelector(".modal-close");
    if (c) c.focus();
  }

  function closeModal(m) {
    m.hidden = true;
    if (m.id === "videoModal") $("videoFrame").innerHTML = "";
    if (!document.querySelector(".modal:not([hidden])")) document.body.style.overflow = "";
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  function openFeaturedWatch(id) {
    var saved = state.events;
    if (featuredCurrentEvents) state.events = featuredCurrentEvents;
    openWatch(id);
    state.events = saved;
  }

  function openWatch(id) {
    var ev = state.events.filter(function (e) { return String(e.id) === String(id); })[0];
    if (!ev) return;
    var comp = (ev.competitions && ev.competitions[0]) || {};
    var away = teamInfo(comp, "away");
    var home = teamInfo(comp, "home");
    var names = broadcastNames(comp);
    var nets = resolveNetworks(names);
    var ota = nets.some(function (n) { return n.ota; });
    $("watchModalGame").textContent = away.name + " at " + home.name + " · " + statusText(ev);
    var html = "";
    if (!nets.length) {
      html += '<div class="watch-option"><strong>Broadcast to be announced.</strong> Check the <a href="https://www.nfl.com/schedules/" target="_blank" rel="noopener noreferrer">official NFL schedule</a>.</div>';
    } else {
      html += "<p><strong>Official broadcast:</strong> " + esc(names.join(", ")) + "</p>";
      html += '<div class="watch-options">' + nets.map(function (n) {
        return '<div class="watch-option"><strong>' + esc(n.name) + "</strong>" + (n.ota ? ' <span class="badge badge-ota">Free Over-the-Air Local TV</span>' : "") +
          "<div>" + n.links.map(function (l) {
            return '<a class="btn btn-small btn-watch" href="' + esc(l[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(l[0]) + "</a>";
          }).join("") + "</div></div>";
      }).join("") + "</div>";
    }
    if (ota) {
      html += '<div class="ota-note"><strong>Free over-the-air option:</strong> This game is on ' + esc(nets.filter(function (n) { return n.ota; }).map(function (n) { return n.name; }).join(" / ")) + ", which is often free with an HD TV antenna in local markets. Check your local listings.</div>";
    } else if (nets.length) {
      html += '<div class="watch-option muted">This game is on a cable or streaming network, so it is not free over the air. Use the official links above.</div>';
    }
    html += '<p class="fine-print">Official, legal viewing options only. NFL Games Live Now does not host or link to streams.</p>';
    $("watchModalBody").innerHTML = html;
    openModal($("watchModal"));
  }

  function openVideo(id, title) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
    $("videoModalTitle").textContent = title || "Official NFL Highlight";
    $("videoFrame").innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + esc(id) + '?rel=0&autoplay=1" title="' + esc(title || "Official NFL highlight") + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>';
    $("videoYtLink").href = "https://www.youtube.com/watch?v=" + encodeURIComponent(id);
    openModal($("videoModal"));
  }

  /* ---------------- Admin ---------------- */
  function sha256Hex(text) {
    var data = new TextEncoder().encode(text);
    return crypto.subtle.digest("SHA-256", data).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }

  function isSignedIn() {
    try { return sessionStorage.getItem(SESSION_KEY) === "1"; } catch (e) { return false; }
  }

  function openAdminEntry() {
    if (isSignedIn()) openAdminPanel();
    else {
      $("loginError").hidden = true;
      $("loginForm").reset();
      openModal($("loginModal"));
      setTimeout(function () { $("loginUser").focus(); }, 30);
    }
  }

  function handleLogin(e) {
    e.preventDefault();
    var user = $("loginUser").value.trim();
    var pass = $("loginPass").value;
    var err = $("loginError");
    if (!window.crypto || !crypto.subtle) {
      err.textContent = "Secure sign-in needs HTTPS. Please open the live site.";
      err.hidden = false;
      return;
    }
    var auth = activeAuth();
    sha256Hex(auth.salt + ":" + pass).then(function (hex) {
      if (user.toLowerCase() === ADMIN_AUTH.username && hex.toLowerCase() === String(auth.hash).toLowerCase()) {
        try { sessionStorage.setItem(SESSION_KEY, "1"); } catch (e2) {}
        $("loginPass").value = "";
        closeModal($("loginModal"));
        openAdminPanel();
      } else {
        err.textContent = "Incorrect username or password.";
        err.hidden = false;
      }
    });
  }

  var draft = null;

  function openAdminPanel() {
    draft = clone(state.config || DEFAULT_CONFIG);
    fillAdminForm();
    setStatus("admStatus", "", "");
    setStatus("admSyncStatus", "", "");
    setStatus("admPassStatus", "", "");
    ["admCurPass", "admNewPass", "admNewPass2"].forEach(function (id) { $(id).value = ""; });
    $("admGhRepo").value = currentRepo();
    updateRepoLinks(currentRepo());
    try {
      var t = sessionStorage.getItem(TOKEN_KEY);
      if (t) { $("admGhToken").value = t; $("admGhRemember").checked = true; }
    } catch (e) {}
    openModal($("adminModal"));
  }

  function setStatus(id, msg, kind) {
    var el = $(id);
    el.textContent = msg || "";
    el.className = "form-status" + (kind ? " " + kind : "");
  }

  function fillAdminForm() {
    var c = draft;
    $("admAnnEnabled").checked = !!(c.announcement && c.announcement.enabled);
    $("admAnnText").value = (c.announcement && c.announcement.text) || "";
    var f = c.featuredGame || {};
    $("admFeatTitle").value = f.title || "";
    $("admFeatMatchup").value = f.matchup || "";
    $("admFeatNote").value = f.note || "";
    $("admFeatUrl").value = f.watchUrl || "";
    $("admFeatAuto").checked = f.pinnedByAdmin !== true;
    renderAdminHighlights();
    renderAdminLinks();
  }

  function renderAdminHighlights() {
    var list = draft.highlights || [];
    $("admHighlights").innerHTML = list.length ? list.map(function (h, i) {
      return '<div class="edit-row" data-hl="' + i + '">' +
        '<input type="text" data-f="id" value="' + esc(h.id) + '" aria-label="Video ID">' +
        '<input type="text" data-f="title" value="' + esc(h.title || "") + '" aria-label="Title">' +
        '<input type="text" data-f="tag" value="' + esc(h.tag || "") + '" aria-label="Tag">' +
        '<button class="btn btn-small btn-danger" type="button" data-remove-hl="' + i + '">Remove</button></div>';
    }).join("") : '<p class="muted">No highlights yet.</p>';
  }

  function renderAdminLinks() {
    var list = draft.customLinks || [];
    $("admLinks").innerHTML = list.length ? list.map(function (l, i) {
      return '<div class="edit-row" data-link="' + i + '">' +
        '<input type="text" data-f="label" value="' + esc(l.label || "") + '" aria-label="Label">' +
        '<input type="text" data-f="url" value="' + esc(l.url || "") + '" aria-label="URL">' +
        '<input type="text" data-f="description" value="' + esc(l.description || "") + '" aria-label="Description">' +
        '<button class="btn btn-small btn-danger" type="button" data-remove-link="' + i + '">Remove</button></div>';
    }).join("") : '<p class="muted">No custom links yet.</p>';
  }

  function parseYouTubeId(input) {
    var s = String(input || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    try {
      var u = new URL(s);
      var host = u.hostname.replace(/^www\.|^m\./, "");
      var id = "";
      if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
      else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
        if (u.searchParams.get("v")) id = u.searchParams.get("v");
        else {
          var m = u.pathname.match(/\/(embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
          if (m) id = m[2];
        }
      }
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
    } catch (e) { return ""; }
  }

  function collectDraft() {
    draft.announcement = { enabled: $("admAnnEnabled").checked, text: $("admAnnText").value.trim() };
    var url = $("admFeatUrl").value.trim();
    draft.featuredGame = {
      title: $("admFeatTitle").value.trim() || "Game of the Week",
      matchup: $("admFeatMatchup").value.trim(),
      note: $("admFeatNote").value.trim(),
      watchUrl: url ? safeHttps(url, "") : "https://www.nfl.com/schedules/",
      pinnedByAdmin: !$("admFeatAuto").checked
    };
    if (draft.featuredGame.pinnedByAdmin && draft.featuredGame.eventId) delete draft.featuredGame.eventId;
    if (!draft.featuredGame.pinnedByAdmin && state.baseConfig && state.baseConfig.featuredGame && state.baseConfig.featuredGame.eventId) draft.featuredGame.eventId = state.baseConfig.featuredGame.eventId;
    if (url && !draft.featuredGame.watchUrl) return "Featured Game watch URL must start with https://";
    var hlErr = "";
    Array.prototype.forEach.call($("admHighlights").querySelectorAll("[data-hl]"), function (row) {
      var i = parseInt(row.getAttribute("data-hl"), 10);
      var raw = row.querySelector('[data-f="id"]').value;
      var id = parseYouTubeId(raw);
      if (!id) hlErr = "Highlight #" + (i + 1) + " needs a valid YouTube URL or 11-character video ID.";
      draft.highlights[i] = { id: id || raw, title: row.querySelector('[data-f="title"]').value.trim(), tag: row.querySelector('[data-f="tag"]').value.trim() };
    });
    if (hlErr) return hlErr;
    var linkErr = "";
    Array.prototype.forEach.call($("admLinks").querySelectorAll("[data-link]"), function (row) {
      var i = parseInt(row.getAttribute("data-link"), 10);
      var u = row.querySelector('[data-f="url"]').value.trim();
      if (!safeHttps(u)) linkErr = "Custom link #" + (i + 1) + " must be an https:// URL.";
      draft.customLinks[i] = { label: row.querySelector('[data-f="label"]').value.trim(), url: u, description: row.querySelector('[data-f="description"]').value.trim() };
    });
    return linkErr;
  }

  function saveAdmin() {
    var err = collectDraft();
    if (err) { setStatus("admStatus", err, "bad"); return; }
    try { localStorage.setItem(LS_KEY, JSON.stringify(draft)); } catch (e) { setStatus("admStatus", "Could not save in this browser.", "bad"); return; }
    state.config = mergeConfig(state.baseConfig || DEFAULT_CONFIG, draft);
    renderConfig();
    setStatus("admStatus", "Saved! Your changes are showing on the page now (this browser).", "ok");
  }

  function resetAdmin() {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    state.config = clone(state.baseConfig || DEFAULT_CONFIG);
    draft = clone(state.config);
    fillAdminForm();
    renderConfig();
    setStatus("admStatus", "Reset to the published defaults.", "ok");
  }

  function changePassword() {
    var cur = $("admCurPass").value;
    var nw = $("admNewPass").value;
    var nw2 = $("admNewPass2").value;
    if (!window.crypto || !crypto.subtle) { setStatus("admPassStatus", "Password changes need HTTPS. Please open the live site.", "bad"); return; }
    if (!cur || !nw) { setStatus("admPassStatus", "Enter your current password and a new password.", "bad"); return; }
    if (nw.length < 8) { setStatus("admPassStatus", "New password must be at least 8 characters.", "bad"); return; }
    if (nw !== nw2) { setStatus("admPassStatus", "The new passwords do not match.", "bad"); return; }
    var auth = activeAuth();
    sha256Hex(auth.salt + ":" + cur).then(function (hex) {
      if (hex.toLowerCase() !== String(auth.hash).toLowerCase()) {
        setStatus("admPassStatus", "Current password is incorrect.", "bad");
        return null;
      }
      var salt = randomSalt();
      return sha256Hex(salt + ":" + nw).then(function (newHash) {
        var rec = { username: "devon", salt: salt, hash: newHash, updatedAt: new Date().toISOString() };
        try { localStorage.setItem(AUTH_KEY, JSON.stringify(rec)); } catch (e) { setStatus("admPassStatus", "Could not save the new password in this browser.", "bad"); return; }
        ["admCurPass", "admNewPass", "admNewPass2"].forEach(function (id) { $(id).value = ""; });
        setStatus("admPassStatus", "Password changed and saved in this browser. Use GitHub Sync to publish it for every device.", "ok");
      });
    }).catch(function () { setStatus("admPassStatus", "Could not change the password. Please try again.", "bad"); });
  }

  function b64utf8(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = "";
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function syncGitHub() {
    var err = collectDraft();
    if (err) { setStatus("admSyncStatus", err, "bad"); return; }
    var token = $("admGhToken").value.trim();
    if (!token) { setStatus("admSyncStatus", "Paste a GitHub token first, or edit the repo directly on GitHub.", "bad"); return; }
    try {
      if ($("admGhRemember").checked) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
    var repo = $("admGhRepo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    if (!REPO_RE.test(repo)) { setStatus("admSyncStatus", "Enter the GitHub repository as owner/repo, for example dannyreese70/nfl-games-live-now.", "bad"); return; }
    try { localStorage.setItem(REPO_KEY, repo); } catch (e) {}
    updateRepoLinks(repo);
    var api = "https://api.github.com/repos/" + repo + "/contents/site-config.json";
    var headers = { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    setStatus("admSyncStatus", "Publishing to GitHub…", "");
    var published = clone(draft);
    published.updatedAt = new Date().toISOString();
    published.githubRepo = repo;
    var authNow = activeAuth();
    published.adminAuth = { username: "devon", salt: authNow.salt, hash: authNow.hash, updatedAt: authNow.updatedAt || "" };
    fetch(api + "?ref=main", { headers: headers })
      .then(function (r) { if (!r.ok) throw new Error("Could not read site-config.json (HTTP " + r.status + "). Check the token permissions."); return r.json(); })
      .then(function (meta) {
        return fetch(api, {
          method: "PUT",
          headers: Object.assign({ "Content-Type": "application/json" }, headers),
          body: JSON.stringify({ message: "Update site-config.json from Devon's Admin Panel", content: b64utf8(JSON.stringify(published, null, 2) + "\n"), sha: meta.sha, branch: "main" })
        });
      })
      .then(function (r) { if (!r.ok) throw new Error("GitHub publish failed (HTTP " + r.status + ")."); return r.json(); })
      .then(function () {
        try { localStorage.setItem(LS_KEY, JSON.stringify(draft)); } catch (e) {}
        state.baseConfig = mergeConfig(DEFAULT_CONFIG, published);
        state.config = mergeConfig(state.baseConfig, draft);
        renderConfig();
        setStatus("admSyncStatus", "Published! GitHub Pages updates in about a minute.", "ok");
      })
      .catch(function (e) { setStatus("admSyncStatus", e.message || "GitHub publish failed.", "bad"); });
  }

  /* ---------------- Events ---------------- */
  function bind() {
    $("navToggle").addEventListener("click", function () {
      var nav = $("mainNav");
      var open = nav.classList.toggle("open");
      this.setAttribute("aria-expanded", open ? "true" : "false");
    });
    Array.prototype.forEach.call($("mainNav").querySelectorAll("a"), function (a) {
      a.addEventListener("click", function () { $("mainNav").classList.remove("open"); });
    });

    document.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("#featuredWhereBtn,[data-watch],[data-video],[data-close],[data-remove-hl],[data-remove-link]") : null;
      if (!t) {
        if (e.target.classList && e.target.classList.contains("modal")) closeModal(e.target);
        return;
      }
      if (t.hasAttribute("data-watch")) openWatch(t.getAttribute("data-watch"));
      else if (t.id === "featuredWhereBtn" && state.featuredEventId) openFeaturedWatch(state.featuredEventId);
      else if (t.hasAttribute("data-video")) openVideo(t.getAttribute("data-video"), t.getAttribute("data-title"));
      else if (t.hasAttribute("data-close")) closeModal(t.closest(".modal"));
      else if (t.hasAttribute("data-remove-hl")) { collectDraftSoft(); draft.highlights.splice(parseInt(t.getAttribute("data-remove-hl"), 10), 1); renderAdminHighlights(); }
      else if (t.hasAttribute("data-remove-link")) { collectDraftSoft(); draft.customLinks.splice(parseInt(t.getAttribute("data-remove-link"), 10), 1); renderAdminLinks(); }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        var open = document.querySelectorAll(".modal:not([hidden])");
        if (open.length) closeModal(open[open.length - 1]);
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (tab) {
      tab.addEventListener("click", function () {
        state.filter = tab.getAttribute("data-filter");
        Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (x) {
          var on = x === tab;
          x.classList.toggle("active", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
        });
        renderGames();
      });
    });

    $("seasonTypeSelect").addEventListener("change", fillWeeks);
    $("loadWeekBtn").addEventListener("click", function () {
      state.selection = { year: $("seasonSelect").value, type: $("seasonTypeSelect").value, week: $("weekSelect").value };
      state.events = [];
      loadScoreboard();
    });
    $("currentWeekBtn").addEventListener("click", function () {
      state.selection = null;
      state.events = [];
      loadScoreboard();
    });
    $("refreshBtn").addEventListener("click", function () { loadScoreboard(); });
    $("autoRefreshToggle").addEventListener("change", function () {
      state.autoRefresh = this.checked;
      resetCountdown();
    });

    $("adminSignInBtn").addEventListener("click", openAdminEntry);
    $("adminSignInBtnMobile").addEventListener("click", openAdminEntry);
    $("loginForm").addEventListener("submit", handleLogin);
    $("adminSignOutBtn").addEventListener("click", function () {
      try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
      $("admGhToken").value = "";
      closeModal($("adminModal"));
    });

    $("admAddHl").addEventListener("click", function () {
      collectDraftSoft();
      var id = parseYouTubeId($("admNewHlUrl").value);
      if (!id) { setStatus("admStatus", "Enter a valid YouTube URL or 11-character video ID.", "bad"); return; }
      draft.highlights = draft.highlights || [];
      draft.highlights.push({ id: id, title: $("admNewHlTitle").value.trim() || "Official NFL Highlight", tag: $("admNewHlTag").value.trim() });
      $("admNewHlUrl").value = $("admNewHlTitle").value = $("admNewHlTag").value = "";
      renderAdminHighlights();
      setStatus("admStatus", "Highlight added. Click Save Instantly to show it.", "");
    });
    $("admAddLink").addEventListener("click", function () {
      collectDraftSoft();
      var url = safeHttps($("admNewLinkUrl").value);
      var label = $("admNewLinkLabel").value.trim();
      if (!url || !label) { setStatus("admStatus", "Custom links need a label and an https:// URL.", "bad"); return; }
      draft.customLinks = draft.customLinks || [];
      draft.customLinks.push({ label: label, url: url, description: $("admNewLinkDesc").value.trim() });
      $("admNewLinkLabel").value = $("admNewLinkUrl").value = $("admNewLinkDesc").value = "";
      renderAdminLinks();
      setStatus("admStatus", "Link added. Click Save Instantly to show it.", "");
    });
    $("admSaveBtn").addEventListener("click", saveAdmin);
    $("admResetBtn").addEventListener("click", resetAdmin);
    $("admSyncBtn").addEventListener("click", syncGitHub);
    $("admChangePassBtn").addEventListener("click", changePassword);
  }

  // Keep in-progress edits in the draft without validating (used before add/remove re-renders).
  function collectDraftSoft() {
    if (!draft) return;
    draft.announcement = { enabled: $("admAnnEnabled").checked, text: $("admAnnText").value.trim() };
    draft.featuredGame = {
      title: $("admFeatTitle").value.trim(),
      matchup: $("admFeatMatchup").value.trim(),
      note: $("admFeatNote").value.trim(),
      watchUrl: $("admFeatUrl").value.trim(),
      pinnedByAdmin: !$("admFeatAuto").checked
    };
    Array.prototype.forEach.call($("admHighlights").querySelectorAll("[data-hl]"), function (row) {
      var i = parseInt(row.getAttribute("data-hl"), 10);
      draft.highlights[i] = { id: row.querySelector('[data-f="id"]').value.trim(), title: row.querySelector('[data-f="title"]').value.trim(), tag: row.querySelector('[data-f="tag"]').value.trim() };
    });
    Array.prototype.forEach.call($("admLinks").querySelectorAll("[data-link]"), function (row) {
      var i = parseInt(row.getAttribute("data-link"), 10);
      draft.customLinks[i] = { label: row.querySelector('[data-f="label"]').value.trim(), url: row.querySelector('[data-f="url"]').value.trim(), description: row.querySelector('[data-f="description"]').value.trim() };
    });
  }

  function init() {
    fillSeasons();
    fillWeeks();
    bind();
    loadConfig();
    loadScoreboard();
    loadFeaturedCurrent();
    startTicker();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
