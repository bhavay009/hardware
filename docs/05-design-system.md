# Phase 2 — Design System

Implementation: [`apps/web/src/app/globals.css`](../apps/web/src/app/globals.css) (tokens),
[`apps/web/src/components/ui`](../apps/web/src/components/ui) (primitives),
[`apps/web/src/components/motion`](../apps/web/src/components/motion) (motion vocabulary).

---

## 1. The design thesis

This is a **B2B tool that a shop owner opens at 7am and stares at all day**, not a
lifestyle brand. So "premium" here means *quiet confidence*, not decoration:

- **Warm graphite, not blue-grey.** Every neutral carries a slight warm cast (hue ≈ 60°).
  Cool greys read as SaaS-generic; warm greys read as concrete, cast iron, kraft paper.
- **Exactly one accent.** Ember orange — safety gear, rust, hot steel. It appears on the
  primary action, the active state, and the data highlight. Nowhere else. A second accent
  is how dashboards become confetti.
- **Type does the heavy lifting.** Oversized display type with tight negative tracking,
  generous whitespace, hairline rules. No drop shadows doing work that hierarchy should do.
- **Density where it counts.** The landing page breathes; the dashboard mock is dense.
  A hardware shop with 4,000 SKUs does not want an airy table.

Deliberately avoided: purple gradients, Inter/Roboto, glassmorphism-on-everything,
stock-photo hero images, and the cream-and-serif editorial look that reads as a magazine
rather than an operations tool.

---

## 2. Colour

Authored in **OKLCH**, not hex. OKLCH is perceptually uniform: a lightness step of 0.05
looks like the same step at every hue. That is what lets the dark theme be a genuine
remap rather than an inverted filter, and it is why `ember-500` and `steel-500` feel like
they belong to the same family despite being 200° apart.

### Two-layer architecture

```
Palette layer      --color-graphite-900, --color-ember-600, --color-steel-500
        ↓ (referenced only by the semantic layer)
Semantic layer     --background, --surface, --muted-foreground, --accent, --border
        ↓ (referenced by every component)
Components         bg-surface, text-muted-foreground, border-border
```

**No component ever references a palette step directly.** This is the single decision that
makes Phase 5 per-tenant store themes a ~14-variable override instead of a codebase audit.

### The dark mode detail that matters

`--accent` is `ember-600` in light mode but `ember-500` in dark. The same orange on
near-black fails contrast and reads muddy — the accent has to *lift* a step. Similarly
`--accent-foreground` flips from near-white to near-black so text on the accent stays
legible in both themes. Inverting a palette without re-picking these two values is the most
common way a dark theme ends up looking cheap.

### Contrast

Body text on background clears **WCAG AA** in both themes (light ≈ 14:1, dark ≈ 13:1).
`--muted-foreground` clears AA for body copy, not just large text. The accent is used for
*fills behind dark text* or *text on subtle tints*, never as thin light-on-light text.

---

## 3. Typography

| Role | Face | Why |
|---|---|---|
| Display / headings | **Space Grotesk** | Technical, drafting-table character; its numerals are excellent for stats and KPI tiles |
| Body / UI | **Manrope** | Humanist, high x-height — stays legible at 13px in a dense ERP table |
| Numeric / codes | **JetBrains Mono** | SKUs, invoice numbers, quantities. Anything that must align in a column |

All three are self-hosted via `next/font` at build time: no request to Google, no
render-blocking, no layout shift, no third-party origin in the critical path.

**Fluid display scale.** `--text-display-lg` is `clamp(3rem, 1.2rem + 8vw, 7rem)`. Headlines
scale continuously with the viewport rather than jumping at breakpoints, which is what makes
the hero feel composed at every width instead of at four widths.

Tracking tightens as size grows (−0.025em → −0.045em), which is the correct optical
compensation — large type looks loose at the tracking that suits body copy.

`text-wrap: balance` on headings and `text-wrap: pretty` on paragraphs kill orphans and
ragged last lines without manual `<br>`.

---

## 4. Motion

Five primitives compose the entire page. A small shared vocabulary is what makes a site read
as *designed* rather than *decorated* — every reveal uses the same distance, duration and curve.

| Primitive | Use |
|---|---|
| `<Reveal>` | Fade + 28px translate on viewport entry. The workhorse. |
| `<Stagger>` / `<StaggerItem>` | Sequenced reveal for grids, 60ms apart |
| `<Parallax>` | Spring-smoothed scroll offset |
| `<TextReveal>` | Word-by-word headline mask — the Apple.com signature |
| `<CountUp>` | Spring-driven number animation for stats |

### The house curve

`cubic-bezier(0.16, 1, 0.3, 1)` — expo-out. Fast departure, long decelerating settle.
**That asymmetry is the thing that reads as expensive.** `ease-in-out` reads as a web page;
`linear` reads as a loading bar.

### Three decisions worth calling out

1. **`TextReveal` splits on words, not characters.** Character splitting shreds text for
   screen readers and breaks ligatures. Here each word is a span, the wrapper carries
   `aria-label` with the full string, and the animated spans are `aria-hidden` — so assistive
   tech reads one clean sentence.
2. **Parallax is spring-smoothed.** Raw `scrollYProgress` is jittery on trackpads. The spring
   is the difference between "floating" and "vibrating".
3. **Reduced motion is honoured twice.** Globally in CSS *and* per-component via
   `useReducedMotion()`. The CSS override alone is not enough: a transform-based entrance
   with a 0.01ms duration would still *snap* into place. The components return a plain
   static render instead. Anyone who set that preference usually did so because motion makes
   them ill — this is not a nice-to-have.

---

## 5. Accessibility

Built in, not retrofitted:

- **Skip-to-content** is the first tab stop on every page.
- **One consistent focus ring** (`:focus-visible`, 2px accent, 2px offset). Never
  `outline: none` without a replacement.
- **Accordion is a real `<button>`** with `aria-expanded` / `aria-controls` and a
  `role="region"` panel — keyboard and screen-reader behaviour correct by construction,
  not by ARIA sprinkled on a `<div onClick>`.
- **Semantic landmarks**: `<header>`, `<main id="main">`, `<nav aria-label>`, `<footer>`,
  `<figure>/<figcaption>` for testimonials, `<dl>` for contact details.
- **Decorative layers are `aria-hidden`** — the blueprint grid, the ember bloom, the
  duplicated half of the brand marquee.
- **The revenue chart carries `role="img"` and a text label** describing the trend, so it
  isn't a silent SVG.
- **Theme toggle renders a stable placeholder until mounted.** Reading `theme` during SSR
  causes a hydration mismatch; suppressing the warning just hides a flash of the wrong icon.

---

## 6. Landing page composition

Ten sections, ordered as an argument rather than a feature list:

| # | Section | Job |
|---|---|---|
| 1 | **Hero** | Claim + product surface. Headline reveals line by line; the dashboard mock de-rotates and lifts on scroll |
| 2 | **Features** | The ERP is the product. Asymmetric bento grid (2-1-1 / 2-1-1) so it doesn't read as a spec sheet |
| 3 | **AI** | Three capabilities, each framed as a sentence a customer would actually say |
| 4 | **Categories** | All 18, with per-category hover tint |
| 5 | **Products** | Real SKUs, real units, real prices — with stock state and discount badges |
| 6 | **Statistics** | Parallax slab, count-up numbers |
| 7 | **Brands** | Infinite marquee, edge-masked, pauses on hover |
| 8 | **Testimonials** | Each carries a *metric*, not just praise |
| 9 | **FAQ** | Sticky left column, accordion right |
| 10 | **Contact** | Form + direct channels |

**The dashboard mock is real DOM, not an image.** It stays crisp on every display, themes
itself in dark mode, costs nothing to download, and doubles as the first working spec for
the Phase 5 admin UI.

---

## 7. Verification

```
✓ next build — compiled successfully, 0 type errors
✓ Route /  →  prerendered as static content
✓ First Load JS: 176 kB
✓ Server-rendered HTML contains all section content (SEO intact)
```

**Not yet verified visually.** I have no browser or screenshot tool in this environment, so
I have confirmed the page compiles, type-checks, prerenders, and serves correct HTML — but
I have not *seen* it rendered. Run `npm run dev` and check it before Phase 3; layout and
motion timing are exactly the things a build cannot validate.

---

## 8. Deferred to later phases

- Shadcn primitives not yet needed on the landing page: Dialog, Sheet, Dropdown, Select,
  Toast, Table, Tabs, Command palette (Phase 4/5)
- Real product photography via Cloudinary `next/image` — currently blueprint placeholder
  plates (Phase 4)
- Chart library decision for the admin dashboard (Phase 5)
- Per-tenant theme injection from `TenantSettings` — the token architecture already
  supports it; the runtime override is Phase 5
- Hindi locale (`next-intl`) — the type stack supports Devanagari, copy is not written
