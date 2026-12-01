import { createClient } from '@supabase/supabase-js'
import { deliverToRecipient, londonToday } from '../../lib/voucher/deliver'

// Runs every morning (see vercel.json). Emails any gift vouchers whose send date
// has arrived, e.g. a birthday or Christmas morning. Each one only ever goes once.
//
// Check what would go without sending: /api/send-scheduled-vouchers?dryRun=1 (with the cron secret).

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY)

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const today = londonToday()
  const { data: due, error } = await supabase
    .from('gift_vouchers')
    .select('id, code, send_on, send_to')
    .eq('email_status', 'scheduled')
    .lte('send_on', today)
    .order('send_on')
  if (error) return res.status(500).json({ error: error.message })

  if (req.query.dryRun === '1') {
    return res.status(200).json({ dryRun: true, today, due })
  }

  const results = []
  for (const v of due) {
    try {
      results.push(await deliverToRecipient(supabase, v.id))
    } catch (err) {
      console.error(`Scheduled voucher ${v.code} error:`, err)
      results.push({ failed: true, code: v.code })
    }
  }
  return res.status(200).json({ today, results })
}
