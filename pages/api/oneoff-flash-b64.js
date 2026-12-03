// Temporary: returns one of the original Supabase flash images as base64 so it
// can be resized offline for the flash review page. Delete after use.
export default async function handler(req, res) {
  const n = String(req.query.n || "").replace(/[^0-9]/g, "");
  if (!n) return res.status(400).json({ error: "n required" });
  const url = `https://jpjhxyvlxytpepddjmoi.supabase.co/storage/v1/object/public/flash-image/Untitled_Artwork%20${n}.jpg`;
  const r = await fetch(url);
  if (!r.ok) return res.status(r.status).json({ error: "fetch failed" });
  const buf = Buffer.from(await r.arrayBuffer());
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ n, b64: buf.toString("base64") });
}
