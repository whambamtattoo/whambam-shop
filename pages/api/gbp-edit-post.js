// Edits the text of, or deletes, one Google Business Profile post.
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY.
// ?id=POST_ID&action=update&summary=...   or   ?id=POST_ID&action=delete
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const { key, id, action } = req.query;
  if (!process.env.INSTAGRAM_CONNECT_KEY || key !== process.env.INSTAGRAM_CONNECT_KEY) return res.status(404).json({ error: "not_found" });
  if (!/^\d+$/.test(id || "")) return res.status(400).json({ error: "bad_id" });
  try {
    const token = await getAccessToken();
    const { accountId, locationId } = await findLocation(token);
    const url = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/localPosts/${id}`;
    let r;
    if (action === "delete") {
      r = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    } else if (action === "update") {
      const summary = String(req.query.summary || "").trim();
      if (!summary || summary.length > 1500) return res.status(400).json({ error: "bad_summary" });
      r = await fetch(`${url}?updateMask=summary`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ summary }),
      });
    } else {
      return res.status(400).json({ error: "bad_action" });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
    return res.status(200).json({ ok: true, action, state: j.state, text: j.summary });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
