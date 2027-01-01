// pages/api/instagram-feed.js
//
// Latest Instagram posts for the portfolio section on whambamtattoo.com.
// Cached at Vercel's edge for 15 minutes, so a new post shows up on the site
// within about 15 minutes and Meta isn't asked on every page view.

import { graphGet, loadConnection } from "../../lib/instagram";

// Posts pinned at the top of Andy's Instagram grid, in grid order.
// Instagram's API doesn't say which posts are pinned, so they're listed here.
// To change them: swap the codes from each post's link (instagram.com/p/CODE/).
const PINNED = ["ClKLQFeDGyB", "CkxpmKYj9MB", "DgNkMeHDvoU"];

const FIELDS = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}";
const shortcode = (link) => (link || "").match(/\/(?:p|reel|tv)\/([^/?#]+)/)?.[1];

function shape(m, pinned = false) {
  return {
    id: m.id,
    type: m.media_type, // IMAGE, VIDEO or CAROUSEL_ALBUM
    image: m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url,
    video: m.media_type === "VIDEO" ? m.media_url : null,
    link: m.permalink,
    caption: (m.caption || "").slice(0, 1000),
    date: m.timestamp,
    pinned,
    items: (m.children?.data || []).map((c) => ({
      type: c.media_type,
      image: c.media_type === "VIDEO" ? c.thumbnail_url : c.media_url,
      video: c.media_type === "VIDEO" ? c.media_url : null,
    })),
  };
}

const ALLOWED_ORIGINS = ["https://www.whambamtattoo.com", "https://whambamtattoo.com"];
const ALLOWED_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+\.framer\.(app|website)$/;

function setCors(req, res) {
  const origin = req.headers.origin;
  const ok = origin && (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGIN_PATTERN.test(origin));
  res.setHeader("Access-Control-Allow-Origin", ok ? origin : ALLOWED_ORIGINS[0]);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
}

export default async function handler(req, res) {
  setCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();

  try {
    const conn = await loadConnection();
    if (!conn) return res.status(503).json({ error: "not_connected", posts: [] });

    const limit = Math.min(parseInt(req.query.limit, 10) || 24, 50);

    // Page back through the account until the latest posts and all pinned ones are found.
    const wanted = new Set(PINNED);
    const pinnedFound = {};
    const latest = [];
    let after = null;
    for (let page = 0; page < 15; page++) {
      const params = { fields: FIELDS, limit: "100" };
      if (after) params.after = after;
      const j = await graphGet(`${conn.igUserId}/media`, params, conn.token);
      for (const m of j.data || []) {
        const code = shortcode(m.permalink);
        if (wanted.has(code)) pinnedFound[code] = m;
        else if (latest.length < limit) latest.push(m);
      }
      after = j.paging?.cursors?.after;
      const done = latest.length >= limit && Object.keys(pinnedFound).length === wanted.size;
      if (done || !j.paging?.next || !after) break;
    }

    const pinned = PINNED.filter((c) => pinnedFound[c]).map((c) => shape(pinnedFound[c], true));
    const posts = [...pinned, ...latest.map((m) => shape(m))].filter((p) => p.image);

    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600");
    return res.status(200).json({ username: conn.username, posts });
  } catch (e) {
    console.error("instagram-feed:", e.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "feed_failed", posts: [] });
  }
}
