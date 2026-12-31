// pages/api/instagram/callback.js
//
// Meta sends Andy back here after he logs in. Swaps the code for a
// system-user token, finds his Instagram account and saves both in Supabase.
// The token is never shown on screen or logged.

import { GRAPH, REDIRECT_URI, supabaseAdmin, findInstagramAccount } from "../../../lib/instagram";

function page(res, status, title, body) {
  res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<title>${title}</title>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 20px;line-height:1.5">
<h1 style="font-size:28px">${title}</h1><p>${body}</p></body>`);
}

function esc(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export default async function handler(req, res) {
  const { code, state, error_description } = req.query;
  const cookieState = (req.headers.cookie || "").match(/(?:^|;\s*)ig_state=([a-f0-9]+)/)?.[1];
  res.setHeader("Set-Cookie", "ig_state=; Path=/api/instagram; HttpOnly; Secure; SameSite=Lax; Max-Age=0");

  if (error_description) return page(res, 400, "Not connected", esc(error_description));
  if (!code || !state || !cookieState || state !== cookieState) {
    return page(res, 400, "Link expired", "Go back and tap the connect link again.");
  }

  try {
    const url = new URL(`${GRAPH}/oauth/access_token`);
    url.searchParams.set("client_id", process.env.META_APP_ID.trim());
    url.searchParams.set("client_secret", process.env.META_APP_SECRET.trim());
    url.searchParams.set("redirect_uri", REDIRECT_URI);
    url.searchParams.set("code", code);
    const r = await fetch(url);
    const j = await r.json();
    if (!r.ok || !j.access_token) throw new Error(j.error?.message || `token exchange ${r.status}`);

    const acct = await findInstagramAccount(j.access_token);
    const { error } = await supabaseAdmin().from("instagram_connection").upsert({
      id: 1,
      access_token: j.access_token,
      ig_user_id: acct.id,
      username: acct.username || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`supabase: ${error.message}`);

    return page(res, 200, "Instagram connected ✓",
      `Connected ${acct.username ? "@" + esc(acct.username) : "your account"}. You can close this page.`);
  } catch (e) {
    console.error("instagram callback:", e.message);
    return page(res, 500, "Something went wrong", esc(e.message));
  }
}
