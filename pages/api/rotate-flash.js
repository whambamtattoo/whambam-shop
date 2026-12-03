import { createClient } from '@supabase/supabase-js';

// Weekly flash rotation (Vercel cron, Monday morning).
// Takes down this week's designs and puts up the SHOW_COUNT designs that
// have gone longest without being shown (never-shown first), so every
// available design gets a turn before any repeats.
// Test without changing anything: /api/rotate-flash?dryRun=1 (with the cron secret).

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY);
const SHOW_COUNT = 20;

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorised' });
  }
  const dryRun = req.query.dryRun === '1';

  try {
    const { data: all, error } = await supabase
      .from('flash_designs')
      .select('id, name, featured, last_featured_at')
      .eq('available', true);
    if (error) throw error;

    const current = all.filter((d) => d.featured).map((d) => d.id);
    // Prefer designs that aren't up this week; oldest (or never) shown first,
    // random order among equals so it doesn't always run in id order.
    const ranked = all
      .map((d) => ({ ...d, r: Math.random() }))
      .sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? 1 : -1;
        const ta = a.last_featured_at ? Date.parse(a.last_featured_at) : 0;
        const tb = b.last_featured_at ? Date.parse(b.last_featured_at) : 0;
        return ta - tb || a.r - b.r;
      });
    const next = ranked.slice(0, SHOW_COUNT);
    const nextIds = next.map((d) => d.id);

    if (!dryRun) {
      const now = new Date().toISOString();
      if (current.length) {
        const { error: e1 } = await supabase.from('flash_designs').update({ featured: false }).in('id', current);
        if (e1) throw e1;
      }
      const { error: e2 } = await supabase
        .from('flash_designs')
        .update({ featured: true, last_featured_at: now })
        .in('id', nextIds);
      if (e2) throw e2;
    }

    res.status(200).json({
      dryRun,
      takenDown: current,
      nowShowing: next.map((d) => ({ id: d.id, name: d.name })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
