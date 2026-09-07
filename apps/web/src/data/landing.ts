/**
 * Landing page content.
 *
 * Only content that is actually rendered lives here. The marketing-template
 * leftovers — invented testimonials, "2,400 shops digitised", a hardcoded
 * product list — were deleted rather than left unused: unrendered fake data is
 * a liability, because the next person to import it publishes a claim about
 * this business that is not true.
 *
 * Held as data, not JSX, for three reasons: it is what the CMS/tenant-settings
 * API will return in Phase 5, it keeps the section components purely
 * presentational, and it makes copy review a single-file diff.
 *
 * Prices are in PAISE, matching the database. Never format money before the
 * render edge.
 */

import {
  BarChart3,
  Boxes,
  FileSpreadsheet,
  Mic,
  ReceiptIndianRupee,
  ScanLine,
  Sparkles,
  Truck,
  Wallet,
} from "lucide-react";

import { SHOP } from "@/config/shop";

export const NAV_LINKS = [
  { label: "Categories", href: "#categories" },
  { label: "Products", href: "#products" },
  { label: "Our shop", href: "#shop" },
  { label: "FAQ", href: "#faq" },
  { label: "Contact", href: "#contact" },
] as const;

/* ── AI capabilities ────────────────────────────────────────────────────── */

export const AI_FEATURES = [
  {
    icon: Sparkles,
    label: "Search in plain words",
    title: "“pipe for kitchen sink”",
    body: "You do not need the exact product name. Describe the job — or type it in Hinglish — and the right fittings come up. Misspellings are handled too.",
  },
  {
    icon: Mic,
    label: "Speak your list",
    title: "“10 bags cement, 5 TMT bar”",
    body: "Say the order the way you would at the counter and it becomes a list you can check and send. Faster than typing on site with dusty hands.",
  },
  {
    icon: FileSpreadsheet,
    label: "Send your estimate",
    title: "A whole BOQ, read in seconds",
    body: "Upload the contractor's estimate, a BOQ or a tender sheet as PDF or Excel. We read the line items and turn them into an enquiry, so you do not retype eighty rows.",
  },
] as const;

/* ── Brands ─────────────────────────────────────────────────────────────── */

// The brands actually on the shelves and boards. Sourced from config/shop.ts
// so the strip can never disagree with the rest of the site.
export const BRANDS = SHOP.brands;

/* ── FAQ ────────────────────────────────────────────────────────────────── */

export const FAQS = [
  {
    q: "How do I get a price?",
    a: "Send your list on WhatsApp — typed out, or a photo of the estimate, BOQ or contractor's list. We reply with rates and what is in stock. You can also call any of the numbers at the bottom of this page, or use the enquiry form.",
  },
  {
    q: "Do you deliver?",
    a: "Yes, locally. Delivery is arranged when the order is confirmed — cement, tanks, pipe lengths and sanitaryware all get delivered to site. Tell us the site address when you send the enquiry so we can factor it in.",
  },
  {
    q: "Do you give a GST bill?",
    a: "Yes. Every sale can be billed with a proper GST invoice, HSN-coded and split CGST/SGST, which you need if you are claiming input credit. Give us your GSTIN with the order.",
  },
  {
    q: "Do you have contractor or bulk rates?",
    a: "Yes. Rates depend on quantity and the item, so send the full list rather than one line — a whole-site list usually prices better than the same items ordered piece by piece. Regular contractors can be set up on a running account.",
  },
  {
    q: "Is everything on this website in stock?",
    a: "The site shows what we normally carry, and stock changes through the day. Anything not on the shelf can usually be arranged quickly from our suppliers — ask and we will tell you honestly how long it will take.",
  },
  {
    q: "Which brands do you stock?",
    a: "Birla HIL and Birlanu putty, tile adhesives and grouts; Ashirvad and Astral pipes and tanks; Berger, Asian Paints and Nerolac paints; Prakash PVC pipes and fittings; Plasto tanks; Wallmont FRP manhole covers, and more. If you need a specific brand, ask.",
  },
  {
    q: "Can I send a photo instead of typing the list?",
    a: "Yes — a photo of the estimate, the site list, or even the old packet is usually the fastest way. Send it on WhatsApp and we will work out what you need.",
  },
] as const;
