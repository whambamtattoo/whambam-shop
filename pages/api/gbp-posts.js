// Lists the posts on the Google Business Profile (read-only).
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY.
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.INSTAGRAM_CONNECT_KEY || req.query.key !== process.env.INSTAGRAM_CONNECT_KEY) return res.status(404).json({ error: "not_found" });
  try {
    const token = await getAccessToken();
    const { accountId, locationId } = await findLocation(token);
    const r = await fetch(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/localPosts?pageSize=20`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
    const posts = (j.localPosts || []).map((p) => ({
      id: p.name.split("/").pop(),
      created: p.createTime,
      state: p.state,
      text: (p.summary || "").slice(0, 90),
      photos: (p.media || []).length,
      button: p.callToAction?.url || null,
    }));
    return res.status(200).json({ posts });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
