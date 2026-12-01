// Email wording and layout for automatically sent gift vouchers, in Andy's voice.

export const esc = (v = '') =>
  String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const FLASH_URL = 'https://www.whambamtattoo.com/flash-tattoos-london'
export const ENQUIRY_URL = 'https://www.whambamtattoo.com/#inquiries'

const P = 'margin:0 0 18px; color:#000000; font-size:16px; line-height:1.55;'
const BTN =
  "display:inline-block; background:#000000; color:#ffffff; padding:14px 0; width:250px; text-align:center; border-radius:8px; text-decoration:none; text-transform:uppercase; font-family:'Bebas Neue', Impact, 'Arial Narrow', sans-serif; font-size:22px; font-weight:700; letter-spacing:1px;"

// "24 December", "24 December 2027" etc, in London time
export const niceDate = (date, withYear = false) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date(typeof date === 'string' && date.length === 10 ? `${date}T12:00:00Z` : date))

export const buttons = () =>
  `<p style="margin:0 0 32px;"><a href="${FLASH_URL}" style="${BTN} margin:0 8px 10px 0;">SEE THE FLASH</a><a href="${ENQUIRY_URL}" style="${BTN.replace('background:#000000', 'background:#990000')} margin:0 0 10px 0;">SEND AN ENQUIRY</a></p>`

export const signature = () => `
  <p style="${P} margin-bottom:0;">Cheers,<br>Andy</p>
  <div style="margin-top:6px; color:#000000; font-size:14px; line-height:1.5;">
    <div style="width:60px; border-top:1px solid #000000; margin:6px 0 10px;"></div>
    <strong>WHAMBAM TATTOO</strong> - American traditional &amp; script<br>
    Good Times Tattoo, 1st Floor, 8 Lower Clapton Road, London E5 0PD &middot; 020 7739 2438<br>
    <a href="https://www.whambamtattoo.com/" style="color:#1a0dab;">WEBSITE</a> &middot;
    <a href="https://www.instagram.com/whambamtattoo/" style="color:#1a0dab;">INSTAGRAM</a> &middot;
    <a href="https://www.facebook.com/whambamtattoo/" style="color:#1a0dab;">FACEBOOK</a>
  </div>`

export const wrap = (inner) => `
  <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap" rel="stylesheet">
  <div style="background:#ffffff; padding:32px 20px; font-family:Arial, Helvetica, sans-serif;">
    <div style="max-width:560px; margin:0 auto;">${inner}</div>
  </div>`

// The key details, in case the PDF gets lost
export const detailsBox = (v) => `
  <p style="${P} background:#f4f4f4; padding:14px 16px; border-radius:8px;">
    <strong>Voucher code:</strong> ${esc(v.code)}<br>
    <strong>Value:</strong> &pound;${Number(v.value)}<br>
    <strong>Valid until:</strong> ${niceDate(v.expires_at, true)}
  </p>`

// Sent to the person the voucher is for
export function recipientEmail(v) {
  const first = (v.recipient_name || '').trim().split(/\s+/)[0]
  const from = (v.from_name || v.buyer_name || '').trim()
  const inner = `
    <p style="${P}">Hey${first ? ` ${esc(first)}` : ''},</p>
    <p style="${P}">${from ? `<strong>${esc(from)}</strong> has` : 'Someone has'} got you a <strong>&pound;${Number(v.value)} Whambam Tattoo gift voucher</strong>!! It's attached to this email, ready to print or keep on your phone.</p>
    ${v.message ? `<p style="${P} font-style:italic;">&ldquo;${esc(v.message)}&rdquo;</p>` : ''}
    ${detailsBox(v)}
    <p style="${P}">It's good for any tattoo with me, flash or custom. When you're ready, book a flash design or send me an enquiry, and just quote your voucher code. It can only be used once, so keep it safe.</p>
    ${buttons()}
    <p style="${P}">Any questions, just reply to this email.</p>
    ${signature()}`
  return {
    subject: from ? `${from} got you a Whambam Tattoo gift voucher!` : "You've got a Whambam Tattoo gift voucher!",
    html: wrap(inner),
  }
}
