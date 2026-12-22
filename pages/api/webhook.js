import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { products } from '../../lib/products'
import { randomInt } from 'crypto'
import { deliverToRecipient, londonToday, voucherAttachment, sendEmail } from '../../lib/voucher/deliver'
import { niceDate } from '../../lib/voucher/emails'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY)

export const config = {
  api: {
    bodyParser: false,
  },
}

async function buffer(readable) {
  const chunks = []
  for await (const chunk of readable) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

const esc = (v = '') =>
  String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const isBlackFriday = (session) => {
  const created = (session.created || Date.now() / 1000) * 1000
  return created >= BLACK_FRIDAY.start && created < BLACK_FRIDAY.end
}

// No 0/O or 1/I/L, so codes can't be misread when someone reads one out
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const randomChunk = () => Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')
const newVoucherCode = (promo) => (promo ? `WB-BF26-${randomChunk()}` : `WB-${randomChunk()}-${randomChunk()}`)

// Who an emailed voucher goes to and when. New shop sends these as metadata.voucher
// ({ t: 'me'|'them', n: name, e: email, d: 'YYYY-MM-DD', m: message, f: from });
// older checkouts used Stripe's custom fields instead.
export function voucherOptions(session) {
  const buyerEmail = session.customer_details?.email || null
  try {
    const o = JSON.parse(session.metadata?.voucher || 'null')
    if (o && (o.t === 'me' || o.t === 'them')) {
      const toThem = o.t === 'them' && !!o.e
      return {
        toThem,
        recipientName: o.n || null,
        email: toThem ? o.e : buyerEmail,
        sendOn: toThem ? o.d || null : null,
        message: o.m || null,
        fromName: o.f || null,
      }
    }
  } catch {}
  const field = (key) => session.custom_fields?.find((f) => f.key === key)?.text?.value || null
  const sendTo = field('send_to')
  const toThem = !!sendTo && sendTo.trim().toLowerCase() !== (buyerEmail || '').toLowerCase()
  return { toThem, recipientName: field('recipient_name'), email: toThem ? sendTo.trim() : buyerEmail, sendOn: null, message: field('message'), fromName: null }
}

// Saves one row per voucher bought (2 × £50 = 2 rows), each with its own random code.
// Safe if Stripe sends the same event twice: rows are keyed on session + position.
export async function recordVouchers(session) {
  const items = JSON.parse(session.metadata?.items || '[]')
  const opts = voucherOptions(session)
  const today = londonToday()
  const promo = isBlackFriday(session)
  const purchased = new Date((session.created || Date.now() / 1000) * 1000)
  const expires = new Date(purchased)
  expires.setFullYear(expires.getFullYear() + 1)

  let index = 0
  for (const item of items.filter((i) => i.variantId?.startsWith('voucher'))) {
    const paid = Number(item.variantId.replace('voucher-', ''))
    for (let n = 0; n < (item.quantity || 1); n++, index++) {
      const row = {
        amount_paid: paid,
        value: (promo && BF_BONUS[paid]) || paid,
        promo: promo && BF_BONUS[paid] ? 'black-friday-2026' : null,
        delivery: item.delivery === 'email' ? 'email' : 'post',
        buyer_name: session.customer_details?.name || null,
        buyer_email: session.customer_details?.email || null,
        recipient_name: item.delivery === 'email' ? opts.recipientName : null,
        send_to: item.delivery === 'email' ? opts.email : null,
        message: item.delivery === 'email' ? opts.message : null,
        from_name: item.delivery === 'email' ? opts.fromName : null,
        send_to_recipient: item.delivery === 'email' && opts.toThem,
        send_on: item.delivery === 'email' && opts.toThem ? (opts.sendOn && opts.sendOn > today ? opts.sendOn : today) : null,
        // 'scheduled' = goes to the recipient on send_on; buyer-bound vouchers ride on the thank-you email
        email_status: item.delivery === 'email' && opts.toThem ? 'scheduled' : 'manual',
        stripe_session_id: session.id,
        stripe_payment_intent: session.payment_intent || null,
        item_index: index,
        purchased_at: purchased.toISOString(),
        expires_at: expires.toISOString(),
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        const { error } = await supabase
          .from('gift_vouchers')
          .upsert({ ...row, code: newVoucherCode(row.promo) }, { onConflict: 'stripe_session_id,item_index', ignoreDuplicates: true })
        if (!error) break
        if (error.code !== '23505') throw error // 23505 = code already taken, so try another
      }
    }
  }

  const { data, error } = await supabase
    .from('gift_vouchers')
    .select('*')
    .eq('stripe_session_id', session.id)
    .order('item_index')
  if (error) throw error
  return data || []
}

// Emails Andy when a gift voucher is bought, with who it goes to and how.
async function notifyVoucherOrder(session, codes = []) {
  const items = JSON.parse(session.metadata?.items || '[]')
  const vouchers = items.filter((i) => i.variantId?.startsWith('voucher'))
  if (!vouchers.length || !process.env.NOTIFICATION_EMAIL || !process.env.RESEND_API_KEY) return

  const opts = voucherOptions(session)
  const buyerEmail = session.customer_details?.email || ''
  const buyerName = session.customer_details?.name || ''
  const emailed = vouchers.some((v) => v.delivery === 'email')
  const lines = vouchers
    .map((v) => `<li>£${v.variantId.replace('voucher-', '')} × ${v.quantity || 1} – <strong>${v.delivery === 'email' ? 'EMAIL' : 'POST'}</strong></li>`)
    .join('')
  const addr = session.shipping_details?.address || session.collected_information?.shipping_details?.address
  const addrText = addr
    ? [session.shipping_details?.name, addr.line1, addr.line2, addr.city, addr.postal_code, addr.country].filter(Boolean).map(esc).join('<br>')
    : ''

  const html = `<div style="font-family:Arial, sans-serif; font-size:15px; line-height:1.5;">
    <p>New gift voucher order (£${(session.amount_total || 0) / 100} paid).</p>
    <ul>${lines}</ul>
    ${codes.length ? `<p><strong>Voucher code${codes.length > 1 ? 's' : ''}:</strong><br>${codes
      .map((c) => `${esc(c.code)} – worth £${Number(c.value)}${Number(c.value) !== Number(c.amount_paid) ? ` (paid £${Number(c.amount_paid)})` : ''}`)
      .join('<br>')}</p>` : '<p><strong>No voucher code saved – add this one to the tracker by hand.</strong></p>'}
    <p><strong>Bought by:</strong> ${esc(buyerName)} – ${esc(buyerEmail)}</p>
    ${emailed ? `<p><strong>Name on voucher:</strong> ${esc(opts.recipientName) || '–'}<br>
    <strong>From:</strong> ${esc(opts.fromName) || '–'}<br>
    <strong>Message:</strong> ${esc(opts.message) || '–'}</p>
    <p><strong>Emailed automatically ✓</strong> ${opts.toThem
      ? (codes.some((c) => c.email_status === 'scheduled')
          ? `– going to ${esc(opts.recipientName || '')} (${esc(opts.email)}) on the morning of ${esc(niceDate(codes.find((c) => c.send_on)?.send_on))}, nothing sent to the buyer.`
          : `– sent to ${esc(opts.recipientName || '')} (${esc(opts.email)}), nothing sent to the buyer.`)
      : `– sent to the buyer (${esc(buyerEmail)}) with their thank-you.`}
    ${codes.some((c) => c.email_status === 'failed') ? '<br><strong style="color:#990000;">One didn\'t send – see the separate email and send it by hand.</strong>' : ''}</p>` : ''}
    ${addrText ? `<p><strong>Post to:</strong><br>${addrText}</p>` : ''}
  </div>`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL,
      to: process.env.NOTIFICATION_EMAIL,
      subject: `Gift voucher order – ${emailed ? 'to email' : 'to post'}`,
      html,
      reply_to: buyerEmail || undefined,
    }),
  })
  if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`)
}


// Black Friday 2026: vouchers bought 27–30 Nov get extra value (see gift voucher plan)
const BLACK_FRIDAY = { start: Date.UTC(2026, 10, 27, 0, 0), end: Date.UTC(2026, 11, 1, 0, 0) }
const BF_BONUS = { 50: 60, 100: 125, 150: 185, 200: 250 }

function thankYouHtml({ name, emailedLine, posted, teeLines, voucherLines }) {
  const p = 'margin:0 0 18px; color:#000000; font-size:16px; line-height:1.55;'
  const btn = "display:inline-block; background:#000000; color:#ffffff; padding:14px 0; width:250px; text-align:center; border-radius:8px; text-decoration:none; text-transform:uppercase; font-family:'Bebas Neue', Impact, 'Arial Narrow', sans-serif; font-size:22px; font-weight:700; letter-spacing:1px;"
  const next = []
  if (emailedLine) next.push(emailedLine)
  if (posted) next.push(`I'll get the voucher card in the post to you first class, usually the next working day.`)
  if (teeLines.length) {
    const many = teeLines.length > 1 || /^\d+ ×/.test(teeLines[0])
    const list = teeLines.length > 1 ? `${teeLines.slice(0, -1).join(', ')} and ${teeLines.at(-1)}` : teeLines[0]
    next.push(`You've ordered ${list}. I'll get ${many ? 'them' : 'it'} packed up and posted out to you as soon as I can.`)
  }
  return `
    <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap" rel="stylesheet">
    <div style="background:#ffffff; padding:32px 20px; font-family:Arial, Helvetica, sans-serif;">
      <div style="max-width:560px; margin:0 auto;">
        <p style="${p}">Hey${name ? ` ${esc(name)}` : ''},</p>
        <p style="${p}">Cheers for your order, really appreciate it!!</p>
        ${voucherLines ? `<p style="${p}">${voucherLines}</p>` : ''}
        ${next.map((t) => `<p style="${p}">${t}</p>`).join('')}
        ${voucherLines ? `<p style="${p}">Vouchers are good for 12 months and can go towards any tattoo with me, flash or custom. If it's for someone outside London, they can use it at one of my guest spots (like Norwich or Bilbao) and it's good for 24 months. When whoever's got it is ready, they can book a flash design or send me an enquiry on the website.</p>
        <p style="margin:0 0 32px;"><a href="https://www.whambamtattoo.com/flash-tattoos-london" style="${btn} margin:0 8px 10px 0;">SEE THE FLASH</a><a href="https://www.whambamtattoo.com/#inquiries" style="${btn.replace('background:#000000', 'background:#990000')} margin:0 0 10px 0;">SEND AN ENQUIRY</a></p>` : ''}
        <p style="${p}">Any questions, just reply to this email.</p>
        <p style="${p} margin-bottom:0;">Cheers,<br>Andy</p>
        <div style="margin-top:6px; color:#000000; font-size:14px; line-height:1.5;">
          <div style="width:60px; border-top:1px solid #000000; margin:6px 0 10px;"></div>
          <strong>WHAMBAM TATTOO</strong> - American traditional &amp; script<br>
          Good Times Tattoo, 1st Floor, 8 Lower Clapton Road, London E5 0PD &middot; 020 7739 2438<br>
          <a href="https://www.whambamtattoo.com/" style="color:#1a0dab;">WEBSITE</a> &middot;
          <a href="https://www.instagram.com/whambamtattoo/" style="color:#1a0dab;">INSTAGRAM</a> &middot;
          <a href="https://www.facebook.com/whambamtattoo/" style="color:#1a0dab;">FACEBOOK</a>
        </div>
      </div>
    </div>`
}

// Sends the buyer a thank-you in Andy's voice for shop orders (vouchers and tees).
export function buildThankYou(session, rows = []) {
  const items = JSON.parse(session.metadata?.items || '[]')
  if (!items.length) return null
  const to = session.customer_details?.email
  if (!to) return null
  const opts = voucherOptions(session)
  const name = (session.customer_details?.name || '').trim().split(/\s+/)[0] || ''
  const vouchers = items.filter((i) => i.variantId?.startsWith('voucher'))
  const isBF = isBlackFriday(session)
  const voucherLines = vouchers.length
    ? vouchers.map((v) => {
        const paid = Number(v.variantId.replace('voucher-', ''))
        const qty = v.quantity > 1 ? `${v.quantity} × ` : 'a '
        const bonus = isBF && BF_BONUS[paid]
        return bonus
          ? `You've got ${qty}£${paid} gift voucher, and because you bought it over Black Friday weekend it'll be made out for <strong>£${bonus}</strong>.`
          : `You've got ${qty}£${paid} gift voucher.`
      }).join('<br>')
    : ''
  const emailed = vouchers.some((v) => v.delivery === 'email')
  const attached = rows.some((r) => r.delivery === 'email')
  const many = rows.filter((r) => r.delivery === 'email').length > 1
  const who = esc(opts.recipientName || opts.email || '')
  const scheduled = rows.find((r) => r.delivery === 'email' && r.email_status === 'scheduled')
  let emailedLine = ''
  if (emailed && !attached) {
    emailedLine = `I'll email the voucher over myself, usually the same day (I'm in Wednesday to Saturday).`
  } else if (emailed && !opts.toThem) {
    emailedLine = `Your voucher${many ? 's are' : "'s"} attached to this email, ready to print or forward on. The code${many ? 's are' : "'s"} on ${many ? 'them' : 'it'} too, so whoever uses it just needs to quote that when they book.`
  } else if (emailed && scheduled) {
    emailedLine = `It'll land in <strong>${who}</strong>'s inbox on the morning of <strong>${esc(niceDate(scheduled.send_on))}</strong>.`
  } else if (emailed) {
    emailedLine = `I've just emailed it straight to <strong>${who}</strong>${opts.recipientName && opts.email ? ` (${esc(opts.email)})` : ''}.`
  }
  const html = thankYouHtml({
    name,
    emailedLine,
    posted: vouchers.some((v) => v.delivery !== 'email'),
    teeLines: items
      .filter((i) => !i.variantId?.startsWith('voucher'))
      .map((i) => {
        const product = products.find((p) => p.id === i.productId)
        const variant = product?.variants.find((v) => v.id === i.variantId)
        const title = product ? `${i.quantity > 1 ? '' : 'the '}${esc(product.name.replace(/^WHAMBAM\s+/i, 'Whambam '))}${product.color ? ` in ${product.color.toLowerCase()}` : ''}` : 'a tee'
        const size = variant ? `, size ${esc(variant.label)}` : ''
        return `${i.quantity > 1 ? `${i.quantity} × ` : ''}<strong>${title}${size}</strong>`
      }),
    voucherLines,
  })
  return { to, subject: vouchers.length ? 'Cheers for your gift voucher order!' : 'Cheers for your order!', html }
}

// Thank-you to the buyer. Vouchers they're sending themselves ("to me") are attached
// as PDFs; vouchers going straight to someone else are not (only the recipient gets those).
// Buyer-bound vouchers count as delivered once this has gone.
async function sendThankYou(session, rows = []) {
  if (!process.env.RESEND_API_KEY) return
  const emailRows = rows.filter((r) => r.delivery === 'email' && !r.send_to_recipient)
  const attachments = []
  for (const r of emailRows) {
    try {
      attachments.push(await voucherAttachment(r))
    } catch (err) {
      console.error(`Voucher PDF failed for ${r.code}:`, err)
    }
  }
  const pdfsOk = attachments.length === emailRows.length
  const email = buildThankYou(session, pdfsOk ? rows : [])
  if (!email) return
  await sendEmail({ to: email.to, subject: email.subject, html: email.html, attachments: pdfsOk ? attachments : [] })
  const mine = emailRows
  if (pdfsOk && mine.length) {
    await supabase
      .from('gift_vouchers')
      .update({ email_status: 'sent', sent_at: new Date().toISOString() })
      .in('id', mine.map((r) => r.id))
      .eq('email_status', 'manual')
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).end()
  }

  const buf = await buffer(req)
  const sig = req.headers['stripe-signature']

  let event
  try {
    event = stripe.webhooks.constructEvent(
      buf,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    )
  } catch (err) {
    console.error('Webhook signature error:', err.message)
    return res.status(400).json({ error: `Webhook Error: ${err.message}` })
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object

    if (session.metadata.type === 'booking') {
      try {
        const {
          fullName, email, phone, location, tattooIdea, size,
          budget, flashDesignRef, slotDate, slotTime,
        } = session.metadata

        await supabase.from('bookings').insert({
          full_name: fullName,
          email,
          phone,
          location,
          tattoo_idea: tattooIdea,
          size,
          budget: budget || null,
          flash_design_ref: flashDesignRef || null,
          slot_date: slotDate,
          slot_time: slotTime,
          deposit_amount: 100,
          stripe_payment_id: session.payment_intent,
          status: 'confirmed',
        })
        console.log('Booking saved:', email)
      } catch (err) {
        console.error('Booking insert error:', err)
      }
      return res.status(200).json({ received: true })
    }

    try {
      const items = JSON.parse(session.metadata.items || '[]')
      for (const item of items) {
        // Only decrement stock for tees, not vouchers
        if (!item.variantId.startsWith('voucher')) {
          const stockId = `${item.productId}-${item.variantId}`

          // Get current stock
          const { data: stockData } = await supabase
            .from('stock')
            .select('quantity')
            .eq('id', stockId)
            .single()
          if (stockData) {
            const newQuantity = Math.max(0, stockData.quantity - (item.quantity || 1))

            await supabase
              .from('stock')
              .update({ quantity: newQuantity, updated_at: new Date().toISOString() })
              .eq('id', stockId)
            console.log(`Stock updated: ${stockId} -> ${newQuantity}`)
          }
        }
      }
    } catch (err) {
      console.error('Stock update error:', err)
    }

    let codes = []
    try {
      codes = await recordVouchers(session)
    } catch (err) {
      console.error('Voucher tracker error:', err)
    }

    // Vouchers going straight to someone today are sent now; later dates wait for the daily job
    const today = londonToday()
    for (const v of codes.filter((c) => c.email_status === 'scheduled' && c.send_on <= today)) {
      try {
        const r = await deliverToRecipient(supabase, v.id)
        if (r.sent) v.email_status = 'sent'
        if (r.failed) v.email_status = 'failed'
      } catch (err) {
        console.error('Voucher delivery error:', err)
      }
    }

    try {
      await notifyVoucherOrder(session, codes)
    } catch (err) {
      console.error('Voucher notification error:', err)
    }

    try {
      await sendThankYou(session, codes)
    } catch (err) {
      console.error('Thank-you email error:', err)
    }
  }

  return res.status(200).json({ received: true })
}
