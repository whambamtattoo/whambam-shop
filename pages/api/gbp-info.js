// Reads the Google Business Profile opening hours (regular + special/holiday hours).
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY.
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.INSTAGRAM_CONNECT_KEY || req.query.key !== process.env.INSTAGRAM_CONNECT_KEY) return res.status(404).json({ error: "not_found" });
  try {
    const token = await getAccessToken();
    const { locationId } = await findLocation(token);
    const r = await fetch(`https://mybusinessbusinessinformation.googleapis.com/v1/locations/${locationId}?readMask=title,regularHours,specialHours,openInfo`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
    return res.status(200).json(j);
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
