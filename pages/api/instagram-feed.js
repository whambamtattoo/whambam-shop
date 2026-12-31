// pages/api/instagram-feed.js
//
// Latest Instagram posts for the portfolio section on whambamtattoo.com.
// Cached at Vercel's edge for 15 minutes, so a new post shows up on the site
// within about 15 minutes and Meta isn't asked on every page view.

import { graphGet, loadConnection } from "../../lib/instagram";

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
    const j = await graphGet(`${conn.igUserId}/media`, {
      fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp",
      limit: String(limit),
    }, conn.token);

    const posts = (j.data || [])
      .map((m) => ({
        id: m.id,
        type: m.media_type, // IMAGE, VIDEO or CAROUSEL_ALBUM
        image: m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url,
        video: m.media_type === "VIDEO" ? m.media_url : null,
        link: m.permalink,
        caption: (m.caption || "").slice(0, 300),
        date: m.timestamp,
      }))
      .filter((p) => p.image);

    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=86400");
    return res.status(200).json({ username: conn.username, posts });
  } catch (e) {
    console.error("instagram-feed:", e.message);
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "feed_failed", posts: [] });
  }
}
