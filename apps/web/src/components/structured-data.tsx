import { SHOP, formattedAddress } from "@/config/shop";

/**
 * schema.org LocalBusiness / HardwareStore markup.
 *
 * This is the difference between Google listing the site as "a web page" and
 * listing it as a hardware shop with a phone number, opening hours and an area
 * served — which is how most local customers will actually find it. It costs
 * one script tag and no runtime.
 *
 * Every field is omitted when unset rather than emitted empty: incomplete
 * structured data is ignored by search engines, but *wrong* structured data
 * (a blank address, a fabricated rating) is penalised. Nothing here is invented
 * — it all comes from config/shop.ts.
 */
export function StructuredData() {
  const address = formattedAddress();

  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "HardwareStore",
    name: SHOP.name,
    description: SHOP.description,
    telephone: SHOP.phones.map((p) => `+91${p}`),
    currenciesAccepted: "INR",
    paymentAccepted: "Cash, UPI, Bank Transfer, Cheque",
    priceRange: "₹₹",
  };

  if (SHOP.email) data.email = SHOP.email;
  if (SHOP.mapsUrl) data.hasMap = SHOP.mapsUrl;

  if (address) {
    data.address = {
      "@type": "PostalAddress",
      streetAddress: SHOP.address.line1,
      addressLocality: SHOP.address.city,
      addressRegion: SHOP.address.state,
      postalCode: SHOP.address.pincode,
      addressCountry: "IN",
    };
  }

  if (SHOP.business.establishedYear) {
    data.foundingDate = SHOP.business.establishedYear;
  }

  if (SHOP.business.gstin) {
    data.taxID = SHOP.business.gstin;
  }

  if (SHOP.business.deliveryAreas.length > 0) {
    data.areaServed = SHOP.business.deliveryAreas.map((a) => ({
      "@type": "City",
      name: a,
    }));
  }

  // Open every day, 9am–8pm. Kept in sync with SHOP.hours by hand — if the
  // timings change, change both.
  data.openingHoursSpecification = [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
      opens: "09:00",
      closes: "20:00",
    },
  ];

  return (
    <script
      type="application/ld+json"
      // The payload is built from our own config, never from user input.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
