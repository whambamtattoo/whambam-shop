// pages/api/instagram/connect.js
//
// One-time link Andy taps to connect his Instagram:
//   https://whambam-shop.vercel.app/api/instagram/connect?key=INSTAGRAM_CONNECT_KEY
// Sends him to Meta's login with the Unified login configuration. Meta then
// sends him back to /api/instagram/callback.

import crypto from "crypto";
import { REDIRECT_URI } from "../../../lib/instagram";

export default function handler(req, res) {
  const { META_APP_ID, META_CONFIG_ID, INSTAGRAM_CONNECT_KEY } = process.env;
  if (!INSTAGRAM_CONNECT_KEY || req.query.key !== INSTAGRAM_CONNECT_KEY) {
    return res.status(404).send("Not found");
  }
  if (!META_APP_ID || !META_CONFIG_ID) {
    return res.status(500).send("META_APP_ID or META_CONFIG_ID is missing in Vercel.");
  }
  const state = crypto.randomBytes(24).toString("hex");
  res.setHeader(
    "Set-Cookie",
    `ig_state=${state}; Path=/api/instagram; HttpOnly; Secure; SameSite=Lax; Max-Age=900`
  );
  const url = new URL("https://www.facebook.com/dialog/oauth");
  url.searchParams.set("client_id", META_APP_ID.trim());
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("config_id", META_CONFIG_ID.trim());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  res.redirect(302, url.toString());
}
