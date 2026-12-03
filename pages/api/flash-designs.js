import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY);

const FIELDS = 'id, name, image_url, subject, size, duration_minutes, price';

// GET /api/flash-designs          -> this week's featured designs (shuffled)
// GET /api/flash-designs?id=123   -> that one design, even if it isn't featured
//                                    this week, so old /book?flash=123 links keep working
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const id = Number(req.query.id);
    if (Number.isInteger(id) && id > 0) {
      const { data, error } = await supabase
        .from('flash_designs')
        .select(FIELDS)
        .eq('id', id)
        .eq('available', true)
        .limit(1);
      if (error) throw error;
      return res.status(200).json({ designs: data || [] });
    }

    const { data, error } = await supabase
      .from('flash_designs')
      .select(FIELDS)
      .eq('featured', true)
      .eq('available', true);

    if (error) throw error;

    const shuffled = [...data].sort(() => Math.random() - 0.5);

    res.status(200).json({ designs: shuffled });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
