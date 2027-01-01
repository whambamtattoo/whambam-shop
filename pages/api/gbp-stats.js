// Google Business Profile performance numbers (views, calls, directions, website clicks).
// Private: needs ?key= matching INSTAGRAM_CONNECT_KEY. ?from=YYYY-MM-DD&to=YYYY-MM-DD
import { getAccessToken, findLocation } from "./google-reviews";

const METRICS = [
  "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
  "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
  "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
  "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
  "CALL_CLICKS",
  "WEBSITE_CLICKS",
  "BUSINESS_DIRECTION_REQUESTS",
];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const { key, from, to } = req.query;
  if (!process.env.INSTAGRAM_CONNECT_KEY || key !== process.env.INSTAGRAM_CONNECT_KEY) return res.status(404).json({ error: "not_found" });
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from || "") || !re.test(to || "")) return res.status(400).json({ error: "bad_dates" });
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  try {
    const token = await getAccessToken();
    const { locationId } = await findLocation(token);
    const p = new URLSearchParams();
    METRICS.forEach((m) => p.append("dailyMetrics", m));
    Object.entries({
      "dailyRange.start_date.year": fy, "dailyRange.start_date.month": fm, "dailyRange.start_date.day": fd,
      "dailyRange.end_date.year": ty, "dailyRange.end_date.month": tm, "dailyRange.end_date.day": td,
    }).forEach(([k, v]) => p.append(k, String(v)));
    const r = await fetch(`https://businessprofileperformance.googleapis.com/v1/locations/${locationId}:fetchMultiDailyMetricsTimeSeries?${p}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: "google_error", status: r.status, detail: j.error?.message });
    const totals = {};
    for (const s of j.multiDailyMetricTimeSeries || []) {
      for (const t of s.dailyMetricTimeSeries || []) {
        totals[t.dailyMetric] = (t.timeSeries?.datedValues || []).reduce((a, d) => a + Number(d.value || 0), 0);
      }
    }
    return res.status(200).json({ from, to, totals });
  } catch (e) {
    return res.status(500).json({ error: "failed", detail: e.message });
  }
}
