// Creates an update ("post") on the Whambam Google Business Profile.
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY. Uses the same Google
// connection as the reviews section (GBP_* env vars).
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const q = { ...req.query, ...(typeof req.body === "object" ? req.body : {}) };
  if (!process.env.INSTAGRAM_CONNECT_KEY || q.key !== process.env.INSTAGRAM_CONNECT_KEY) {
    return res.status(404).json({ error: "not_found" });
  }
  const summary = String(q.summary || "").trim();
  const url = String(q.url || "").trim();
  const photos = String(q.photos || q.photo || "").split("|").map((x) => x.trim()).filter(Boolean);
  if (!summary || summary.length > 1500) return res.status(400).json({ error: "summary_missing_or_too_long" });
  if (url && !url.startsWith("https://www.whambamtattoo.com/")) return res.status(400).json({ error: "bad_url" });
  if (photos.some((x) => !x.startsWith("https://"))) return res.status(400).json({ error: "bad_photo" });

  try {
    const token = await getAccessToken();
    const { accountId, locationId } = await findLocation(token);
    const body = { languageCode: "en-GB", topicType: "STANDARD", summary };
    if (url) body.callToAction = { actionType: "LEARN_MORE", url };
    if (photos.length) body.media = photos.map((sourceUrl) => ({ mediaFormat: "PHOTO", sourceUrl }));
    const r = await fetch(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/localPosts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
    return res.status(200).json({ ok: true, state: j.state, searchUrl: j.searchUrl, name: j.name, photos: (j.media || []).length });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
