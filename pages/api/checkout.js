import Stripe from 'stripe'
import { products } from '../../lib/products'
import { createClient } from '@supabase/supabase-js'
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY)
const SHIPPING_RATES = {
  uk_free: process.env.STRIPE_SHIPPING_UK_FREE,
  uk_standard: process.env.STRIPE_SHIPPING_UK_STANDARD,
  international: process.env.STRIPE_SHIPPING_INTL,
  international_tracked: process.env.STRIPE_SHIPPING_INTL_TRACKED,
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max)

// Checks the emailed-voucher options from the shop. Returns { value } or { error }.
function voucherOptionsFrom(body) {
  const v = body?.voucher
  if (!v) return { value: null }
  const t = v.sendTo === 'them' ? 'them' : 'me'
  const out = { t, m: clean(v.message, 180), f: clean(v.fromName, 50) }
  if (t === 'them') {
    out.n = clean(v.recipientName, 50)
    out.e = clean(v.recipientEmail, 100).toLowerCase()
    if (!EMAIL_RE.test(out.e)) return { error: "Please add a proper email address for who it's going to." }
    if (v.sendOn) {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
      const limit = new Date(); limit.setFullYear(limit.getFullYear() + 1)
      const max = limit.toISOString().slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.sendOn) || v.sendOn < today || v.sendOn > max) {
        return { error: 'Please pick a send date between today and a year from now.' }
      }
      if (v.sendOn > today) out.d = v.sendOn
    }
  }
  Object.keys(out).forEach((k) => !out[k] && delete out[k])
  // Stripe metadata values max out at 500 characters
  while (out.m && JSON.stringify(out).length > 490) out.m = out.m.slice(0, -5)
  return { value: out }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  try {
    const { items } = req.body
    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'No items in cart' })
    }
    const voucherOpts = voucherOptionsFrom(req.body)
    if (voucherOpts.error) {
      return res.status(400).json({ error: voucherOpts.error })
    }
    const lineItems = []
    let hasPhysicalItems = false
    let hasVouchers = false
    let hasPostedVouchers = false
    let hasEmailedVouchers = false
    for (const cartItem of items) {
      const product = products.find(p => p.id === cartItem.productId)
      if (!product) continue
      const variant = product.variants.find(v => v.id === cartItem.variantId)
      if (!variant) continue
      if (product.category === 'tee') {
        const { data: stockData } = await supabase
          .from('stock')
          .select('quantity')
          .eq('id', `${cartItem.productId}-${cartItem.variantId}`)
          .single()
        if (!stockData || stockData.quantity < cartItem.quantity) {
          return res.status(400).json({
            error: `Sorry, ${product.name} (${variant.label}) is out of stock.`
          })
        }
        hasPhysicalItems = true
      } else {
        hasVouchers = true
        if (cartItem.delivery === 'email') hasEmailedVouchers = true
        else hasPostedVouchers = true
      }
      let itemName = product.name
      if (product.color) itemName += ` — ${product.color}`
      if (product.category === 'tee') itemName += ` (${variant.label})`
      if (product.category === 'voucher') {
        itemName += ` (${variant.label}) – ${cartItem.delivery === 'email' ? 'emailed' : 'posted'}`
      }
      lineItems.push({
        price_data: {
          currency: 'gbp',
          product_data: {
            name: itemName,
            description: product.category === 'voucher'
              ? (cartItem.delivery === 'email'
                  ? 'Emailed over as a printable voucher. Valid 12 months (24 months at my guest spots outside London), redeemable against any tattoo by Whambam Tattoo.'
                  : 'Voucher card posted out. Valid 12 months (24 months at my guest spots outside London), redeemable against any tattoo by Whambam Tattoo.')
              : product.description,
            images: product.image ? [product.image] : [],
          },
          unit_amount: variant.price * 100,
        },
        quantity: cartItem.quantity || 1,
      })
    }
    // Only ask for an address and postage when something actually gets posted
    const needsPosting = hasPhysicalItems || hasPostedVouchers
    let shippingOptions
    if (hasPhysicalItems) {
      shippingOptions = [
        { shipping_rate: SHIPPING_RATES.uk_standard },
        { shipping_rate: SHIPPING_RATES.international_tracked },
      ]
    } else {
      shippingOptions = [
        { shipping_rate: SHIPPING_RATES.uk_free },
        { shipping_rate: SHIPPING_RATES.international },
      ]
    }

    const sessionParams = {
      payment_method_types: ['card'],
      line_items: lineItems,
      mode: 'payment',
      success_url: `https://www.whambamtattoo.com/?success=true#shop`,
      cancel_url: `https://www.whambamtattoo.com/?cancelled=true#shop`,
      metadata: {
        source: 'whambamtattoo.com',
        items: JSON.stringify(items.map(i => ({
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
          ...(i.delivery ? { delivery: i.delivery } : {}),
        }))),
        ...(hasEmailedVouchers && voucherOpts.value ? { voucher: JSON.stringify(voucherOpts.value) } : {}),
      },
    }

    if (needsPosting) {
      sessionParams.shipping_address_collection = {
        allowed_countries: ['GB', 'US', 'CA', 'AU', 'DE', 'FR', 'ES', 'IT', 'NL', 'BE', 'PT', 'SE', 'NO', 'DK', 'FI', 'IE', 'NZ', 'JP'],
      }
      sessionParams.shipping_options = shippingOptions
    }

    // The new shop asks who/when/message before checkout; older versions use Stripe's fields
    if (hasEmailedVouchers && !voucherOpts.value) {
      sessionParams.custom_fields = [
        {
          key: 'recipient_name',
          label: { type: 'custom', custom: 'Name on the voucher' },
          type: 'text',
          optional: true,
          text: { maximum_length: 60 },
        },
        {
          key: 'send_to',
          label: { type: 'custom', custom: 'Email it to (blank = your email)' },
          type: 'text',
          optional: true,
          text: { maximum_length: 120 },
        },
        {
          key: 'message',
          label: { type: 'custom', custom: 'Message for the voucher' },
          type: 'text',
          optional: true,
          text: { maximum_length: 200 },
        },
      ]
      sessionParams.custom_text = {
        submit: {
          message: "Your voucher is emailed over as soon as you've paid.",
        },
      }
    }

    const session = await stripe.checkout.sessions.create(sessionParams)
    return res.status(200).json({ url: session.url })
  } catch (error) {
    console.error('Stripe error:', error)
    return res.status(500).json({ error: 'Failed to create checkout session' })
  }
}
