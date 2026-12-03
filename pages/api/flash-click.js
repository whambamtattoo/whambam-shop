import { createClient } from '@supabase/supabase-js';

// Records a tap on a flash design from the website.
// POST { id, kind } where kind is "open" (tapped to see it bigger) or "book" (tapped Book).
// Sent with navigator.sendBeacon, so it never slows the page down.

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY);
const KINDS = new Set(['open', 'book']);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const id = Number(body && body.id);
    const kind = String((body && body.kind) || '');
    if (!Number.isInteger(id) || id <= 0 || !KINDS.has(kind)) {
      return res.status(400).json({ error: 'Bad request' });
    }
    const { error } = await supabase.from('flash_clicks').insert({ flash_id: id, kind });
    if (error) throw error;
    res.status(204).end();
  } catch (err) {
    res.status(500).json({ error: 'Could not record' });
  }
}
