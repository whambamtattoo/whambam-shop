// Adds photos to the Whambam Google Business Profile gallery.
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY. Photos passed as
// ?photos=url1|url2 (public https image links, max 25 per call).
import { getAccessToken, findLocation } from "./google-reviews";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const q = req.query;
  if (!process.env.INSTAGRAM_CONNECT_KEY || q.key !== process.env.INSTAGRAM_CONNECT_KEY) {
    return res.status(404).json({ error: "not_found" });
  }
  const photos = String(q.photos || "").split("|").map((x) => x.trim()).filter((x) => x.startsWith("https://")).slice(0, 25);
  if (!photos.length) return res.status(400).json({ error: "no_photos" });
  try {
    const token = await getAccessToken();
    const { accountId, locationId } = await findLocation(token);
    const endpoint = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/media`;
    const results = await Promise.all(
      photos.map(async (sourceUrl) => {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ mediaFormat: "PHOTO", locationAssociation: { category: "ADDITIONAL" }, sourceUrl }),
        });
        const j = await r.json().catch(() => ({}));
        return { photo: sourceUrl.split("/").pop(), ok: r.ok, error: r.ok ? undefined : j.error?.message };
      })
    );
    return res.status(200).json({ added: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok) });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
