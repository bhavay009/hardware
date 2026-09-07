"use client";

import { Clock, MapPin, MessageCircle, Phone } from "lucide-react";
import { SHOP, formatPhone, telHref, mapsEnabled } from "@/config/shop";

/**
 * The thin red utility strip above the header.
 *
 * The reference layout puts account-adjacent links here — Track Order, Compare,
 * Wishlist, Sign in. This shop has no accounts, so those slots carry the things
 * a customer here actually uses: the phone number, WhatsApp, opening hours and
 * directions. Same furniture, real functions.
 *
 * Desktop only. On a phone this strip would eat 40px of a sticky header for
 * links that are better placed under the thumb — see MobileActionBar.
 */
export function TopBar() {
  return (
    <div className="hidden bg-accent text-[oklch(0.99_0_0)] lg:block">
      <div className="container-page">
        <div className="flex h-10 items-center justify-between gap-4 text-xs">
          <p className="hidden shrink-0 sm:block">
            Welcome to <span className="font-semibold text-gold">{SHOP.name}</span>
          </p>

          <div className="flex flex-1 items-center justify-end gap-5">
            <a
              href={telHref(SHOP.phones[0])}
              className="flex items-center gap-1.5 transition-opacity hover:opacity-80"
            >
              <Phone className="size-3.5" aria-hidden />
              <span>{formatPhone(SHOP.phones[0])}</span>
            </a>

            <a
              href={`https://wa.me/${SHOP.whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 transition-opacity hover:opacity-80"
            >
              <MessageCircle className="size-3.5" aria-hidden />
              WhatsApp
            </a>

            <span className="hidden items-center gap-1.5 lg:flex">
              <Clock className="size-3.5" aria-hidden />
              {SHOP.hours}
            </span>

            {mapsEnabled && (
              <a
                href={SHOP.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden items-center gap-1.5 transition-opacity hover:opacity-80 md:flex"
              >
                <MapPin className="size-3.5" aria-hidden />
                Directions
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
