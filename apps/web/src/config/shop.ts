/**
 * Shop identity — the single place your details live.
 *
 * Everything customer-facing reads from here: the nav, the hero, the footer,
 * page titles, the WhatsApp quote link and the email quote link. Change a value
 * once and it changes everywhere, so there is never a stale phone number left
 * in a corner of the site.
 *
 * Details below were read off the shop's own signage in the photos. Anything I
 * could not read is marked and left empty rather than invented — an invented
 * email address on a "send us a quote" button is worse than no button.
 */

export const SHOP = {
  /**
   * The signboard reads "SHREE LUXMI SANITARY & HARDWARE". That spelling is
   * used here because it is what your customers see on the shop and on your
   * Birla/Ashirvad boards. If you'd rather use "Shree Laxmi Hardware", change
   * these two lines — nothing else needs touching.
   */
  name: "Shree Luxmi Sanitary & Hardware",
  shortName: "Shree Luxmi",

  tagline: "Sanitary, hardware, paints & pipes",
  /** Primary online service market. Coverage is still checked pincode-by-pincode. */
  serviceMarket: "Gurugram",
  description:
    "Sanitaryware, pipes and fittings, paints, putty, tile adhesives, water tanks and hardware — trade rates, GST billing, delivered locally.",

  /**
   * The first entry is the primary: it is what the call buttons dial, what the
   * header and top bar show, and it leads the footer list. The second is the
   * alternate. Reorder the array to change which handset leads.
   */
  phones: ["8826835746", "9891900046"],

  /** WhatsApp destination for quote requests. Country code required, no "+". */
  whatsapp: "918448619046",

  /**
   * ⚠️ NOT SET — I could not read an email address anywhere in the photos and
   * will not guess one. Until you fill this in, the "Email us" option is hidden
   * everywhere automatically and WhatsApp is used on its own. Nothing breaks.
   */
  email: "",

  address: {
    line1: "",
    city: "",
    state: "",
    pincode: "",
  },

  /**
   * Registration and trading details.
   *
   * Everything here is optional and hidden while empty — a trade site that
   * prints a blank GSTIN or an invented "Established 1998" is less credible
   * than one that simply does not mention it. Fill in what is true.
   */
  business: {
    /** 15-character GSTIN. Shown in the footer and used in structured data. */
    gstin: "",
    /** e.g. "1998" — drives the "Serving contractors since …" line. */
    establishedYear: "",
    /** Areas you actually deliver to, e.g. ["Delhi", "Noida", "Ghaziabad"]. */
    deliveryAreas: [] as string[],
  },

  /** Shown on the contact card. Adjust to your actual timings. */
  hours: "Open all 7 days · 9:00 am – 8:00 pm",

  /** Optional Google Maps link. Leave empty to hide the "Directions" button. */
  mapsUrl: "",

  /** Optional Instagram profile link. Leave empty to hide the footer icon. */
  instagramUrl: "",

  /** Brands visible on your shelves and boards, used by the brand strip. */
  brands: [
    "Birla HIL",
    "Birlanu",
    "Ashirvad",
    "Astral",
    "Berger",
    "Asian Paints",
    "Nerolac",
    "Prakash Pipes",
    "Plasto",
    "Wallmont",
    "Jumbo",
    "Aquafresh",
  ],
} as const;

/** True when the email quote route is usable. Drives whether the UI offers it. */
export const emailEnabled = SHOP.email.length > 0;

/** True when we can show a directions button. */
export const mapsEnabled = SHOP.mapsUrl.length > 0;

/** True when we can show an Instagram link. */
export const instagramEnabled = SHOP.instagramUrl.length > 0;

/** True when there is a postal address worth printing. */
export const addressEnabled = SHOP.address.line1.length > 0;

/** Full address on one line, or "" when not configured. */
export function formattedAddress(): string {
  const a = SHOP.address;
  return [a.line1, a.city, a.state, a.pincode].filter(Boolean).join(", ");
}

/** "9891900046" -> "+91 98919 00046", for display only. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10);
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** tel: href for a click-to-call link. */
export function telHref(phone: string): string {
  return `tel:+91${phone.replace(/\D/g, "").slice(-10)}`;
}
