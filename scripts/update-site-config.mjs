#!/usr/bin/env node
// NFL Games Live Now — daily auto-updater (Node.js built-ins only, zero dependencies).
// Updates site-config.json: highlights (official NFL YouTube RSS), featuredGame (ESPN public scoreboard,
// unless featuredGame.pinnedByAdmin === true), and lastAutoUpdated.
// NEVER touches adminAuth, announcement, customLinks, githubRepo, or any other admin-managed field.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = join(ROOT, "site-config.json");
const RSS_URL = "https://www.youtube.com/feeds/videos.xml?channel_id=UCDVYQ4Zhbm3S2dlz7P1GBDg";
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const ESPN_ALT = "https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HIGHLIGHT_COUNT = 6;

const log = (...a) => console.log("[auto-update]", ...a);

async function getText(url, accept) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": UA, "Accept": accept || "*/*", "Accept-Language": "en-US,en;q=0.9" }
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/* ---------------- Highlights ---------------- */
function parseFeed(xml) {
  const entries = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = (e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
    const title = decodeEntities((e.match(/<media:title>([\s\S]*?)<\/media:title>/) || e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "").trim();
    const link = (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || "";
    const published = (e.match(/<published>([^<]+)<\/published>/) || [])[1] || "";
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) entries.push({ id, title, isShort: /\/shorts\//.test(link), published });
  }
  return entries;
}

function tagFor(title) {
  const wk = title.match(/week\s*(\d{1,2})/i);
  const wkText = wk ? `Week ${wk[1]} ` : "";
  if (/full game/i.test(title)) return `${wkText}Full Game`.trim();
  if (/recap/i.test(title)) return `${wkText}Recap`.trim();
  if (/preview/i.test(title)) return `${wkText}Previews`.trim();
  if (/best plays/i.test(title)) return `${wkText}Best Plays`.trim();
  if (/highlights/i.test(title)) return `${wkText}Highlights`.trim();
  if (/throwback/i.test(title)) return "Throwback";
  return wkText ? wkText.trim() : "Official NFL";
}

function pickHighlights(entries) {
  const nonShorts = entries.filter((e) => !e.isShort);
  const pool = nonShorts.length >= HIGHLIGHT_COUNT ? nonShorts : nonShorts.concat(entries.filter((e) => e.isShort));
  const preferred = pool.filter((e) => /highlight|recap|full game|best plays|vs\.?|game/i.test(e.title));
  const rest = pool.filter((e) => !preferred.includes(e));
  return preferred.concat(rest).slice(0, HIGHLIGHT_COUNT).map((e) => ({ id: e.id, title: e.title, tag: tagFor(e.title) }));
}

/* ---------------- Featured game ---------------- */
const WATCH = [
  [/\bcbs\b/i, "https://www.cbssports.com/nfl/"],
  [/\bfox\b/i, "https://www.foxsports.com/nfl"],
  [/\bnbc\b/i, "https://www.nbcsports.com/nfl"],
  [/\babc\b|espn/i, "https://www.espn.com/nfl/"],
  [/prime|amazon/i, "https://www.amazon.com/gp/video/sports"],
  [/nfl\s*net|nfl\+/i, "https://www.nfl.com/network/watch/"]
];
const PRIME = /nbc|espn|\babc\b|prime|amazon|nfl\s*net|netflix/i;

function networks(comp) {
  const names = [];
  (comp.broadcasts || []).forEach((b) => (b.names || []).forEach((n) => names.push(n)));
  if (!names.length) (comp.geoBroadcasts || []).forEach((g) => g.media && g.media.shortName && names.push(g.media.shortName));
  return [...new Set(names)];
}

function teamName(comp, side) {
  const t = (comp.competitors || []).find((c) => c.homeAway === side);
  return (t && t.team && (t.team.displayName || t.team.name)) || "TBD";
}

function isNightKickoff(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return false;
  const hour = Number(d.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }));
  return hour >= 19 || hour < 2;
}

function etKickoff(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).replace(" at ", " · ") + " ET";
}

function chooseFeatured(events) {
  const list = (events || []).map((ev) => {
    const comp = (ev.competitions && ev.competitions[0]) || {};
    const st = (ev.status && ev.status.type && ev.status.type.state) || "pre";
    return { ev, comp, st, nets: networks(comp), time: Date.parse(ev.date) || 0 };
  });
  const live = list.filter((g) => g.st === "in").sort((a, b) => a.time - b.time);
  if (live.length) return live.find((g) => g.nets.some((n) => PRIME.test(n))) || live[0];
  const upcoming = list.filter((g) => g.st === "pre").sort((a, b) => a.time - b.time);
  if (upcoming.length) {
    // Marquee = prime-time / national broadcast game among the next slate; otherwise the next scheduled game.
    const soonest = upcoming[0].time;
    const window = upcoming.filter((g) => g.time - soonest <= 6 * 24 * 3600 * 1000);
    const primeTime = window.filter((g) => g.nets.some((n) => PRIME.test(n)) && isNightKickoff(g.ev.date));
    return primeTime[0] || window.find((g) => g.nets.some((n) => PRIME.test(n))) || upcoming[0];
  }
  return null;
}

function featuredFrom(g) {
  const away = teamName(g.comp, "away");
  const home = teamName(g.comp, "home");
  const ota = g.nets.some((n) => /\b(cbs|fox|nbc|abc)\b/i.test(n));
  let note = g.st === "in" ? `Live now · ${g.ev.status.type.shortDetail || ""}` : etKickoff(g.ev.date);
  if (g.nets.length) note += ` · ${g.nets.join(" / ")}`;
  if (ota) note += " — free over the air in local markets";
  let watchUrl = "https://www.nfl.com/schedules/";
  for (const n of g.nets) {
    const hit = WATCH.find(([re]) => re.test(n));
    if (hit) { watchUrl = hit[1]; break; }
  }
  return { matchup: `${away} at ${home}`, note: note.replace(/\s+/g, " ").trim(), watchUrl, eventId: String(g.ev.id) };
}

async function fetchScoreboard() {
  for (const base of [ESPN, ESPN_ALT]) {
    try {
      const data = JSON.parse(await getText(base, "application/json"));
      if (Array.isArray(data.events)) return data;
    } catch (e) {
      log(`ESPN fetch failed on ${new URL(base).hostname}: ${e.message}`);
    }
  }
  return null;
}

/* ---------------- Main ---------------- */
async function main() {
  const original = readFileSync(CONFIG_PATH, "utf8");
  const config = JSON.parse(original);
  const before = JSON.stringify({ highlights: config.highlights, featuredGame: config.featuredGame });
  const preserved = JSON.stringify({ adminAuth: config.adminAuth, announcement: config.announcement, customLinks: config.customLinks });

  // Highlights
  try {
    const entries = parseFeed(await getText(RSS_URL, "application/atom+xml,application/xml,text/xml"));
    const picks = pickHighlights(entries);
    if (picks.length) {
      config.highlights = picks;
      log(`highlights: ${picks.length} official NFL videos from RSS`);
    } else {
      log("highlights: RSS had no usable videos; keeping existing highlights");
    }
  } catch (e) {
    log(`highlights: RSS unreachable (${e.message}); keeping existing highlights`);
  }

  // Featured Game of the Week
  const pinned = !!(config.featuredGame && config.featuredGame.pinnedByAdmin === true);
  if (pinned) {
    log("featuredGame: pinned by admin; leaving it unchanged");
  } else {
    const sb = await fetchScoreboard();
    const g = sb && chooseFeatured(sb.events);
    if (g) {
      const f = featuredFrom(g);
      config.featuredGame = Object.assign({}, config.featuredGame || {}, { title: (config.featuredGame && config.featuredGame.title) || "Game of the Week" }, f, { pinnedByAdmin: false });
      log(`featuredGame: ${f.matchup} (${f.note})`);
    } else {
      log("featuredGame: no live/upcoming game found or ESPN unreachable; keeping existing featured game");
    }
  }

  const after = JSON.stringify({ highlights: config.highlights, featuredGame: config.featuredGame });
  const changed = before !== after || !config.lastAutoUpdated;
  if (changed) config.lastAutoUpdated = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

  const check = JSON.stringify({ adminAuth: config.adminAuth, announcement: config.announcement, customLinks: config.customLinks });
  if (check !== preserved) throw new Error("Safety check failed: admin-managed fields would change. Aborting without writing.");

  if (!changed) {
    log("No content changes; site-config.json left as is.");
  } else {
    writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
    log(`site-config.json updated (lastAutoUpdated ${config.lastAutoUpdated}).`);
  }
  if (process.env.GITHUB_OUTPUT) {
    writeFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`, { flag: "a" });
  }
}

main().catch((e) => {
  console.error("[auto-update] ERROR", e.message);
  process.exit(1);
});
