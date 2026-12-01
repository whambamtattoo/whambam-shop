import { buildVoucherPdf } from './pdf'
import { recipientEmail, esc } from './emails'

// Today's date in London as YYYY-MM-DD
export const londonToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

export async function sendEmail({ to, subject, html, attachments, replyTo }) {
  if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL,
      to,
      subject,
      html,
      ...(attachments?.length ? { attachments } : {}),
      reply_to: replyTo || process.env.NOTIFICATION_EMAIL || undefined,
    }),
  })
  if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`)
}

// The filled-in voucher as an email attachment
export async function voucherAttachment(v) {
  const pdf = await buildVoucherPdf({
    message: v.message,
    fromName: v.from_name,
    recipientName: v.recipient_name,
    value: v.value,
    purchasedAt: v.purchased_at,
    code: v.code,
  })
  return { filename: `Whambam-gift-voucher-${v.code}.pdf`, content: pdf.toString('base64') }
}

// Tells Andy when a voucher couldn't be sent, so he can do it by hand
export async function alertAndy(v, err) {
  if (!process.env.NOTIFICATION_EMAIL) return
  try {
    await sendEmail({
      to: process.env.NOTIFICATION_EMAIL,
      subject: `Voucher ${v.code} didn't send – please email it by hand`,
      html: `<div style="font-family:Arial, sans-serif; font-size:15px; line-height:1.5;">
        <p>The gift voucher <strong>${esc(v.code)}</strong> (&pound;${Number(v.value)}) couldn't be emailed automatically.</p>
        <p><strong>Was going to:</strong> ${esc(v.recipient_name || '')} – ${esc(v.send_to || v.buyer_email || '')}<br>
        <strong>Bought by:</strong> ${esc(v.buyer_name || '')} – ${esc(v.buyer_email || '')}</p>
        <p>It's marked as "failed" in the gift_vouchers table. Error: ${esc(String(err?.message || err).slice(0, 300))}</p>
      </div>`,
    })
  } catch (e) {
    console.error('Could not alert Andy:', e)
  }
}

// Emails a voucher to its recipient, once. Safe to call twice (e.g. Stripe retrying):
// only the call that moves it from "scheduled" to "sending" actually sends.
export async function deliverToRecipient(supabase, id) {
  const { data: v, error } = await supabase
    .from('gift_vouchers')
    .update({ email_status: 'sending' })
    .eq('id', id)
    .eq('email_status', 'scheduled')
    .select('*')
    .maybeSingle()
  if (error) throw error
  if (!v) return { skipped: true }

  try {
    const { subject, html } = recipientEmail(v)
    await sendEmail({ to: v.send_to, subject, html, attachments: [await voucherAttachment(v)], replyTo: process.env.NOTIFICATION_EMAIL })
    await supabase.from('gift_vouchers').update({ email_status: 'sent', sent_at: new Date().toISOString(), email_error: null }).eq('id', id)
    return { sent: true, code: v.code }
  } catch (err) {
    console.error(`Voucher ${v.code} send failed:`, err)
    await supabase.from('gift_vouchers').update({ email_status: 'failed', email_error: String(err?.message || err).slice(0, 500) }).eq('id', id)
    await alertAndy(v, err)
    return { failed: true, code: v.code }
  }
}
