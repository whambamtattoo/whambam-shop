// Lists the photos in the Google Business Profile gallery (read-only).
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY.
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.INSTAGRAM_CONNECT_KEY || req.query.key !== process.env.INSTAGRAM_CONNECT_KEY) return res.status(404).json({ error: "not_found" });
  try {
    const token = await getAccessToken();
    const { accountId, locationId } = await findLocation(token);
    const items = [];
    let pageToken = "";
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/media?pageSize=100${pageToken ? `&pageToken=${pageToken}` : ""}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const j = await r.json();
      if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
      for (const m of j.mediaItems || []) {
        items.push({ id: m.name.split("/").pop(), created: m.createTime, category: m.locationAssociation?.category, url: m.googleUrl, thumb: m.thumbnailUrl, description: m.description || "" });
      }
      if (!j.nextPageToken) break;
      pageToken = j.nextPageToken;
    }
    return res.status(200).json({ count: items.length, items });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
