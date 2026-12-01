import { PDF } from '../../lib/oneoff-voucher-mark'

// One-off: email Mark his birthday gift voucher (removed straight after use).
let done = false
export default async function handler(req, res) {
  if (req.query.t !== '5621d2f11799c345b550fa1684e42c08') return res.status(404).end()
  if (done) return res.status(409).json({ error: 'already sent' })
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL,
      to: 'mark.ashley.d@icloud.com',
      reply_to: process.env.NOTIFICATION_EMAIL || undefined,
      subject: "Happy birthday Mark! You've got a Whambam tattoo voucher 🎉",
      html: "<link href=\"https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap\" rel=\"stylesheet\">\n<div style=\"background:#ffffff; padding:32px 20px; font-family:Arial, Helvetica, sans-serif;\">\n  <div style=\"max-width:560px; margin:0 auto;\">\n    <p style=\"margin:0 0 18px; color:#000; font-family:'Bebas Neue', Impact, 'Arial Narrow', sans-serif; font-size:40px; line-height:1;\">HAPPY BIRTHDAY MARK!!</p>\n    <p style=\"margin:0 0 18px; color:#000; font-size:16px; line-height:1.55;\">Your cousin Zoe has treated you to a tattoo gift voucher with me, <strong>WHAMBAM TATTOO</strong> at Good Times Tattoo. It's attached to this email.</p>\n    <p style=\"margin:0 0 18px; color:#000; font-size:16px; line-height:1.55;\">Had no idea Zoe was your cousin, small world!! Can't wait to tattoo you mate.</p>\n    <div style=\"margin:0 0 22px; padding:16px 18px; border:2px solid #000; border-radius:8px;\">\n      <p style=\"margin:0 0 10px; color:#990000; font-size:12px; letter-spacing:.12em; text-transform:uppercase; font-weight:700;\">The important bits</p>\n      <p style=\"margin:0; color:#000; font-size:16px; line-height:1.7;\">Voucher code: <strong>WB-BF26-H3M9</strong><br>Value: <strong>\u00a360</strong><br>Valid until: <strong>28 November 2027</strong></p>\n    </div>\n    <p style=\"margin:0 0 18px; color:#000; font-size:16px; line-height:1.55;\">It's good for any tattoo with me, flash or custom. Have a look at my flash, or send me an enquiry with your idea and we'll sort something out. When you're ready to book, you just need to quote the code above. It's a one-use gift card, so keep it safe!!</p>\n    <p style=\"margin:0 0 32px;\"><a href=\"https://www.whambamtattoo.com/flash-tattoos-london\" style=\"display:inline-block; background:#000; color:#fff; padding:14px 0; width:250px; text-align:center; border-radius:8px; text-decoration:none; font-family:'Bebas Neue', Impact, 'Arial Narrow', sans-serif; font-size:22px; letter-spacing:1px; margin:0 8px 10px 0;\">SEE THE FLASH</a><a href=\"https://www.whambamtattoo.com/#inquiries\" style=\"display:inline-block; background:#990000; color:#fff; padding:14px 0; width:250px; text-align:center; border-radius:8px; text-decoration:none; font-family:'Bebas Neue', Impact, 'Arial Narrow', sans-serif; font-size:22px; letter-spacing:1px; margin:0 0 10px 0;\">SEND AN ENQUIRY</a></p>\n    <p style=\"margin:0 0 18px; color:#000; font-size:16px; line-height:1.55;\">Any questions, just reply to this email.</p>\n    <p style=\"margin:0; color:#000; font-size:16px; line-height:1.55;\">Cheers,<br>Andy</p>\n    <div style=\"margin-top:6px; color:#000; font-size:14px; line-height:1.5;\">\n      <div style=\"width:60px; border-top:1px solid #000; margin:6px 0 10px;\"></div>\n      <strong>WHAMBAM TATTOO</strong> - American traditional &amp; script<br>\n      Good Times Tattoo, 1st Floor, 8 Lower Clapton Road, London E5 0PD &middot; 020 7739 2438<br>\n      <a href=\"https://www.whambamtattoo.com/\" style=\"color:#1a0dab;\">WEBSITE</a> &middot; <a href=\"https://www.instagram.com/whambamtattoo/\" style=\"color:#1a0dab;\">INSTAGRAM</a> &middot; <a href=\"https://www.facebook.com/whambamtattoo/\" style=\"color:#1a0dab;\">FACEBOOK</a>\n    </div>\n  </div>\n</div>\n",
      attachments: [{ filename: 'whambam-gift-voucher.pdf', content: PDF }],
    }),
  })
  const body = await r.text()
  if (r.ok) done = true
  return res.status(r.status).send(body)
}
