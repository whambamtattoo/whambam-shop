import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { VOUCHER_TEMPLATE_JPG, SCRIPT_FONT_TTF } from './assets'

// Page is the same size as Andy's Vista PDF. Positions below are measured on the
// original 2434px-wide artwork and converted to PDF points.
const PAGE_W = 663.8182
const PAGE_H = 745.0909
const PX = PAGE_W / 2434
const x = (px) => px * PX
const y = (px) => PAGE_H - px * PX // PDF measures from the bottom

const INK = rgb(0.05, 0.05, 0.05)
const GAP = '  ' // the handwriting font's spaces are very narrow, so use two

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}
// "28th November 2026", in London time
export function longDate(date) {
  const d = new Date(date)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric' })
      .formatToParts(d).map((p) => [p.type, p.value])
  )
  return `${ordinal(Number(parts.day))} ${parts.month} ${parts.year}`
}

// Shrinks the text until it fits the width (and line count), then returns the lines.
function fitLines(font, text, maxWidth, startSize, minSize, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  for (let size = startSize; size >= minSize; size -= 1) {
    const lines = []
    let line = ''
    for (const w of words) {
      const test = line ? `${line}${GAP}${w}` : w
      if (font.widthOfTextAtSize(test, size) <= maxWidth) line = test
      else { if (line) lines.push(line); line = w }
    }
    if (line) lines.push(line)
    const tooWide = lines.some((l) => font.widthOfTextAtSize(l, size) > maxWidth)
    if (lines.length <= maxLines && !tooWide) return { size, lines }
  }
  // Last resort: cut it down so it never spills off the card
  let t = words.join(' ')
  while (t.length > 1 && font.widthOfTextAtSize(t, minSize) > maxWidth * maxLines) t = t.slice(0, -1)
  return fitLines(font, t, maxWidth, minSize, minSize, maxLines)
}

// Builds one filled-in voucher PDF and returns it as a Buffer.
export async function buildVoucherPdf({ message, fromName, recipientName, value, purchasedAt, code }) {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  pdf.setTitle(`Whambam Tattoo gift voucher ${code}`)
  pdf.setAuthor('Whambam Tattoo')

  const page = pdf.addPage([PAGE_W, PAGE_H])
  const bg = await pdf.embedJpg(Buffer.from(VOUCHER_TEMPLATE_JPG, 'base64'))
  page.drawImage(bg, { x: 0, y: 0, width: PAGE_W, height: PAGE_H })

  const script = await pdf.embedFont(Buffer.from(SCRIPT_FONT_TTF, 'base64'), { subset: false })
  const sans = await pdf.embedFont(StandardFonts.Helvetica)

  // MESSAGE: up to 3 centred lines in the big box
  if (message) {
    const boxL = 360, boxR = 2180, top = 450, bottom = 975
    const { size, lines } = fitLines(script, message, x(boxR - boxL), 40, 20, 3)
    const lineH = size * 1.25
    const blockH = lineH * lines.length
    const mid = (y(top) + y(bottom)) / 2
    lines.forEach((line, i) => {
      const w = script.widthOfTextAtSize(line, size)
      page.drawText(line, {
        x: x((boxL + boxR) / 2) - w / 2,
        y: mid + blockH / 2 - lineH * (i + 1) + size * 0.3,
        size, font: script, color: INK,
      })
    })
  }

  // FROM: one line after the label
  if (fromName) {
    const { size, lines } = fitLines(script, fromName, x(2180 - 680), 34, 16, 1)
    page.drawText(lines[0], { x: x(680), y: y(1110), size, font: script, color: INK })
  }

  // THIS VOUCHER ENTITLES ... (centred on the dotted line)
  const who = recipientName || 'You'
  {
    const { size, lines } = fitLines(script, who, x(2100 - 300), 40, 18, 1)
    const w = script.widthOfTextAtSize(lines[0], size)
    page.drawText(lines[0], { x: x(1200) - w / 2, y: y(1822), size, font: script, color: INK })
  }

  // TO £ ...
  page.drawText(String(Number(value)), { x: x(525), y: y(1992), size: 29, font: sans, color: INK })

  // TO BE REDEEMED WITHIN ONE YEAR FROM ...
  page.drawText(longDate(purchasedAt), { x: x(625), y: y(2322), size: 29, font: sans, color: INK })

  // VOUCHER CODE: ...
  page.drawText(code, { x: x(1420), y: y(2405), size: 10.5, font: sans, color: INK })

  return Buffer.from(await pdf.save())
}
