/**
 * Demo seed — a catalogue big enough to actually look at.
 *
 * `seed.ts` is the minimal fixture: one product, enough to drive an order
 * through the state machine. That is the right size for a smoke test and the
 * wrong size for looking at a storefront, where one product across eighteen
 * categories tells you nothing about whether the grid, the filters, the facets
 * or the empty states work.
 *
 * This seeds a plausible Jaipur hardware shop: eighteen categories, real brands,
 * ~70 SKUs at believable Indian trade prices, stock through the ledger, staff and
 * customer logins, historical orders so the admin dashboard has a shape, and the
 * synonym table the search actually depends on.
 *
 * Idempotent, like the base seed — safe to re-run.
 *
 *   DATABASE_URL=... npx tsx packages/db/prisma/seed-demo.ts
 */
import {
  PrismaClient,
  PlanTier,
  ProductStatus,
  StockMovementType,
  UnitOfMeasure,
  UserRole,
  MembershipStatus,
  OrderStatus,
  PaymentStatus,
  PaymentMethod,
} from "@prisma/client";
import { hash, Algorithm } from "@node-rs/argon2";

const prisma = new PrismaClient();

/** Same argon2id parameters the API uses, so these logins actually work. */
const argonOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Prices are in paise. ₹395 = 39500. */
const rupees = (n: number) => Math.round(n * 100);

type SeedVariant = {
  sku: string;
  name: string;
  unit: UnitOfMeasure;
  mrp: number;
  price: number;
  cost: number;
  stock: number;
};

type SeedProduct = {
  name: string;
  slug: string;
  brand: string;
  hsn: string;
  gst: number;
  short: string;
  keywords: string[];
  specs?: Array<[string, string]>;
  variants: SeedVariant[];
};

/* ── The catalogue ────────────────────────────────────────────────────────── */

const CATEGORIES: Array<{ name: string; slug: string; icon: string; products: SeedProduct[] }> = [
  {
    name: "Cement",
    slug: "cement",
    icon: "Layers",
    products: [
      {
        name: "UltraTech PPC Cement",
        slug: "ultratech-ppc-cement",
        brand: "UltraTech",
        hsn: "25232930",
        gst: 28,
        short: "Portland Pozzolana Cement, 50 kg bag",
        keywords: ["cement", "bori", "ppc", "ultratech", "bag"],
        specs: [["Grade", "PPC"], ["Weight", "50 kg"], ["Setting time", "30 min initial"]],
        variants: [
          { sku: "CEM-UT-PPC-50", name: "50 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(450), price: rupees(395), cost: rupees(350), stock: 1200 },
        ],
      },
      {
        name: "ACC Gold Water Shield Cement",
        slug: "acc-gold-water-shield",
        brand: "ACC",
        hsn: "25232930",
        gst: 28,
        short: "Water-repellent PPC for exteriors, 50 kg",
        keywords: ["cement", "acc", "waterproof cement", "bori"],
        variants: [
          { sku: "CEM-ACC-GOLD-50", name: "50 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(470), price: rupees(415), cost: rupees(372), stock: 640 },
        ],
      },
      {
        name: "Ambuja Plus OPC 53 Grade",
        slug: "ambuja-plus-opc-53",
        brand: "Ambuja",
        hsn: "25232910",
        gst: 28,
        short: "Ordinary Portland Cement 53 grade for RCC work",
        keywords: ["cement", "opc", "53 grade", "ambuja", "rcc"],
        variants: [
          { sku: "CEM-AMB-OPC53-50", name: "50 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(490), price: rupees(432), cost: rupees(388), stock: 480 },
        ],
      },
      {
        name: "Birla White Wall Care Putty",
        slug: "birla-white-wall-putty",
        brand: "Birla White",
        hsn: "32149010",
        gst: 18,
        short: "White cement based putty for interior and exterior walls",
        keywords: ["putty", "wall putty", "birla white", "safedi"],
        variants: [
          { sku: "CEM-BW-PUTTY-40", name: "40 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(1250), price: rupees(1080), cost: rupees(940), stock: 210 },
          { sku: "CEM-BW-PUTTY-20", name: "20 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(660), price: rupees(575), cost: rupees(500), stock: 340 },
        ],
      },
    ],
  },
  {
    name: "Steel",
    slug: "steel",
    icon: "Bolt",
    products: [
      {
        name: "TATA Tiscon 500D TMT Bar",
        slug: "tata-tiscon-500d-tmt",
        brand: "TATA Tiscon",
        hsn: "72142000",
        gst: 18,
        short: "High-strength ribbed TMT reinforcement bar, 12 m length",
        keywords: ["tmt", "sariya", "steel bar", "rod", "tata", "reinforcement"],
        specs: [["Grade", "Fe 500D"], ["Length", "12 m"], ["Standard", "IS 1786"]],
        variants: [
          { sku: "STL-TT-8MM", name: "8 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(430), price: rupees(392), cost: rupees(360), stock: 900 },
          { sku: "STL-TT-10MM", name: "10 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(670), price: rupees(612), cost: rupees(562), stock: 760 },
          { sku: "STL-TT-12MM", name: "12 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(960), price: rupees(878), cost: rupees(806), stock: 620 },
          { sku: "STL-TT-16MM", name: "16 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(1710), price: rupees(1562), cost: rupees(1434), stock: 380 },
        ],
      },
      {
        name: "JSW Neosteel MS Angle",
        slug: "jsw-ms-angle",
        brand: "JSW",
        hsn: "72161000",
        gst: 18,
        short: "Mild steel L-angle for fabrication and framing",
        keywords: ["angle", "ms angle", "patti", "steel", "fabrication"],
        variants: [
          { sku: "STL-JSW-ANG-40", name: "40x40x5 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(1180), price: rupees(1045), cost: rupees(950), stock: 180 },
          { sku: "STL-JSW-ANG-50", name: "50x50x6 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(1760), price: rupees(1580), cost: rupees(1440), stock: 120 },
        ],
      },
      {
        name: "Binding Wire 18 Gauge",
        slug: "binding-wire-18g",
        brand: "Generic",
        hsn: "72171000",
        gst: 18,
        short: "Annealed GI binding wire for tying reinforcement",
        keywords: ["binding wire", "tar", "wire", "gi wire"],
        variants: [
          { sku: "STL-BW-18", name: "1 kg coil", unit: UnitOfMeasure.KG, mrp: rupees(95), price: rupees(82), cost: rupees(71), stock: 500 },
        ],
      },
    ],
  },
  {
    name: "Electrical",
    slug: "electrical",
    icon: "Zap",
    products: [
      {
        name: "Havells Life Line Plus HRFR Cable",
        slug: "havells-lifeline-hrfr-cable",
        brand: "Havells",
        hsn: "85444999",
        gst: 18,
        short: "Heat-resistant flame-retardant copper house wire, 90 m coil",
        keywords: ["wire", "cable", "tar", "copper wire", "havells", "electrical"],
        specs: [["Conductor", "99.97% pure copper"], ["Insulation", "HRFR PVC"], ["Length", "90 m"]],
        variants: [
          { sku: "ELE-HAV-1.0", name: "1.0 sq mm", unit: UnitOfMeasure.COIL, mrp: rupees(1690), price: rupees(1420), cost: rupees(1240), stock: 140 },
          { sku: "ELE-HAV-1.5", name: "1.5 sq mm", unit: UnitOfMeasure.COIL, mrp: rupees(2450), price: rupees(2070), cost: rupees(1810), stock: 165 },
          { sku: "ELE-HAV-2.5", name: "2.5 sq mm", unit: UnitOfMeasure.COIL, mrp: rupees(3980), price: rupees(3360), cost: rupees(2940), stock: 110 },
        ],
      },
      {
        name: "Anchor Roma Modular Switch",
        slug: "anchor-roma-switch",
        brand: "Anchor",
        hsn: "85365090",
        gst: 18,
        short: "16 A one-way modular switch, white",
        keywords: ["switch", "modular switch", "button", "anchor", "roma"],
        variants: [
          { sku: "ELE-ANC-SW-6A", name: "6 A one-way", unit: UnitOfMeasure.PIECE, mrp: rupees(85), price: rupees(62), cost: rupees(48), stock: 900 },
          { sku: "ELE-ANC-SW-16A", name: "16 A one-way", unit: UnitOfMeasure.PIECE, mrp: rupees(145), price: rupees(108), cost: rupees(84), stock: 640 },
        ],
      },
      {
        name: "Legrand MCB Single Pole",
        slug: "legrand-mcb-sp",
        brand: "Legrand",
        hsn: "85362010",
        gst: 18,
        short: "C-curve miniature circuit breaker, 10 kA breaking capacity",
        keywords: ["mcb", "breaker", "fuse", "legrand", "circuit breaker"],
        variants: [
          { sku: "ELE-LG-MCB-16", name: "16 A SP", unit: UnitOfMeasure.PIECE, mrp: rupees(420), price: rupees(318), cost: rupees(262), stock: 260 },
          { sku: "ELE-LG-MCB-32", name: "32 A SP", unit: UnitOfMeasure.PIECE, mrp: rupees(480), price: rupees(364), cost: rupees(300), stock: 190 },
        ],
      },
      {
        name: "Philips T-Bulb LED",
        slug: "philips-tbulb-led",
        brand: "Philips",
        hsn: "85395000",
        gst: 12,
        short: "Cool daylight LED bulb, B22 base",
        keywords: ["bulb", "led", "light", "philips", "lamp"],
        variants: [
          { sku: "ELE-PH-LED-9W", name: "9 W", unit: UnitOfMeasure.PIECE, mrp: rupees(180), price: rupees(124), cost: rupees(96), stock: 700 },
          { sku: "ELE-PH-LED-12W", name: "12 W", unit: UnitOfMeasure.PIECE, mrp: rupees(230), price: rupees(162), cost: rupees(126), stock: 520 },
        ],
      },
    ],
  },
  {
    name: "Plumbing",
    slug: "plumbing",
    icon: "Droplets",
    products: [
      {
        name: "Astral CPVC Pro Pipe",
        slug: "astral-cpvc-pro-pipe",
        brand: "Astral",
        hsn: "39172390",
        gst: 18,
        short: "SDR 11 hot and cold water CPVC pipe, 3 m length",
        keywords: ["cpvc", "pipe", "paip", "hot water pipe", "astral", "bathroom pipe"],
        specs: [["Standard", "ASTM D2846"], ["Length", "3 m"], ["Max temp", "93 °C"]],
        variants: [
          { sku: "PLB-AST-CPVC-15", name: '1/2" (15 mm)', unit: UnitOfMeasure.PIECE, mrp: rupees(310), price: rupees(258), cost: rupees(214), stock: 420 },
          { sku: "PLB-AST-CPVC-20", name: '3/4" (20 mm)', unit: UnitOfMeasure.PIECE, mrp: rupees(470), price: rupees(392), cost: rupees(325), stock: 300 },
          { sku: "PLB-AST-CPVC-25", name: '1" (25 mm)', unit: UnitOfMeasure.PIECE, mrp: rupees(690), price: rupees(576), cost: rupees(478), stock: 180 },
        ],
      },
      {
        name: "Supreme PVC Elbow 90°",
        slug: "supreme-pvc-elbow-90",
        brand: "Supreme",
        hsn: "39174000",
        gst: 18,
        short: "Solvent-weld PVC elbow fitting",
        keywords: ["elbow", "kohni", "fitting", "pvc", "bend", "pipe fitting"],
        variants: [
          { sku: "PLB-SUP-ELB-15", name: '1/2"', unit: UnitOfMeasure.PIECE, mrp: rupees(28), price: rupees(19), cost: rupees(14), stock: 1500 },
          { sku: "PLB-SUP-ELB-20", name: '3/4"', unit: UnitOfMeasure.PIECE, mrp: rupees(38), price: rupees(26), cost: rupees(19), stock: 1200 },
        ],
      },
      {
        name: "Finolex PVC Tee",
        slug: "finolex-pvc-tee",
        brand: "Finolex",
        hsn: "39174000",
        gst: 18,
        short: "Equal tee for branch connections",
        keywords: ["tee", "tee joint", "fitting", "pvc", "pipe fitting"],
        variants: [
          { sku: "PLB-FIN-TEE-15", name: '1/2"', unit: UnitOfMeasure.PIECE, mrp: rupees(34), price: rupees(23), cost: rupees(17), stock: 1100 },
          { sku: "PLB-FIN-TEE-20", name: '3/4"', unit: UnitOfMeasure.PIECE, mrp: rupees(46), price: rupees(31), cost: rupees(23), stock: 850 },
        ],
      },
      {
        name: "Jaquar Angular Stop Cock",
        slug: "jaquar-angular-stop-cock",
        brand: "Jaquar",
        hsn: "84818030",
        gst: 18,
        short: "Chrome-finish quarter-turn angle valve with wall flange",
        keywords: ["stop cock", "tap", "valve", "nal", "angle valve", "jaquar"],
        variants: [
          { sku: "PLB-JAQ-ASC-15", name: '1/2" chrome', unit: UnitOfMeasure.PIECE, mrp: rupees(1450), price: rupees(1160), cost: rupees(940), stock: 160 },
        ],
      },
    ],
  },
  {
    name: "Paint",
    slug: "paint",
    icon: "Paintbrush",
    products: [
      {
        name: "Asian Paints Apcolite Premium Emulsion",
        slug: "asian-paints-apcolite-emulsion",
        brand: "Asian Paints",
        hsn: "32091010",
        gst: 18,
        short: "Washable interior emulsion with a smooth sheen finish",
        keywords: ["paint", "rang", "emulsion", "asian paints", "interior paint"],
        specs: [["Coverage", "140 sq ft/litre/coat"], ["Finish", "Sheen"], ["Drying", "4-6 hours recoat"]],
        variants: [
          { sku: "PNT-AP-APC-1L", name: "1 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(430), price: rupees(368), cost: rupees(310), stock: 240 },
          { sku: "PNT-AP-APC-4L", name: "4 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(1620), price: rupees(1385), cost: rupees(1170), stock: 160 },
          { sku: "PNT-AP-APC-20L", name: "20 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(7450), price: rupees(6340), cost: rupees(5360), stock: 45 },
        ],
      },
      {
        name: "Berger Weathercoat Anti-Dust",
        slug: "berger-weathercoat-antidust",
        brand: "Berger",
        hsn: "32091090",
        gst: 18,
        short: "Exterior emulsion that resists dust pickup and algae",
        keywords: ["exterior paint", "weather coat", "berger", "outside paint", "rang"],
        variants: [
          { sku: "PNT-BRG-WC-4L", name: "4 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(2180), price: rupees(1840), cost: rupees(1560), stock: 90 },
          { sku: "PNT-BRG-WC-10L", name: "10 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(5100), price: rupees(4320), cost: rupees(3660), stock: 55 },
        ],
      },
      {
        name: "Nerolac Synthetic Enamel",
        slug: "nerolac-synthetic-enamel",
        brand: "Nerolac",
        hsn: "32089019",
        gst: 18,
        short: "High-gloss enamel for wood and metal surfaces",
        keywords: ["enamel", "paint", "gloss", "nerolac", "wood paint", "metal paint"],
        variants: [
          { sku: "PNT-NRL-ENM-1L", name: "1 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(520), price: rupees(438), cost: rupees(372), stock: 180 },
        ],
      },
    ],
  },
  {
    name: "Plywood",
    slug: "plywood",
    icon: "Layers3",
    products: [
      {
        name: "Century Ply Sainik MR Plywood",
        slug: "century-sainik-mr-plywood",
        brand: "CenturyPly",
        hsn: "44121000",
        gst: 18,
        short: "Moisture-resistant commercial plywood, 8x4 ft sheet",
        keywords: ["plywood", "ply", "lakdi", "board", "century", "sheet"],
        specs: [["Size", "2440 x 1220 mm"], ["Grade", "MR"], ["Core", "Hardwood"]],
        variants: [
          { sku: "PLY-CEN-MR-12", name: "12 mm", unit: UnitOfMeasure.SHEET, mrp: rupees(2280), price: rupees(1960), cost: rupees(1690), stock: 85 },
          { sku: "PLY-CEN-MR-18", name: "18 mm", unit: UnitOfMeasure.SHEET, mrp: rupees(3240), price: rupees(2790), cost: rupees(2400), stock: 62 },
        ],
      },
      {
        name: "Greenply Club Prime BWP Plywood",
        slug: "greenply-club-prime-bwp",
        brand: "Greenply",
        hsn: "44121000",
        gst: 18,
        short: "Boiling-water-proof marine grade plywood for kitchens",
        keywords: ["plywood", "bwp", "marine ply", "waterproof ply", "greenply"],
        variants: [
          { sku: "PLY-GRN-BWP-18", name: "18 mm", unit: UnitOfMeasure.SHEET, mrp: rupees(4560), price: rupees(3920), cost: rupees(3380), stock: 40 },
        ],
      },
    ],
  },
  {
    name: "Tiles",
    slug: "tiles",
    icon: "Grid3x3",
    products: [
      {
        name: "Kajaria Vitrified Floor Tile",
        slug: "kajaria-vitrified-floor-tile",
        brand: "Kajaria",
        hsn: "69072100",
        gst: 18,
        short: "Double-charge vitrified tile, 600x600 mm, matte finish",
        keywords: ["tile", "tiles", "floor tile", "vitrified", "kajaria", "farsi"],
        specs: [["Size", "600 x 600 mm"], ["Finish", "Matte"], ["Per box", "4 pieces / 1.44 sq m"]],
        variants: [
          { sku: "TIL-KAJ-VIT-600", name: "600x600 mm box", unit: UnitOfMeasure.BOX, mrp: rupees(1150), price: rupees(940), cost: rupees(790), stock: 220 },
        ],
      },
      {
        name: "Somany Ceramic Wall Tile",
        slug: "somany-ceramic-wall-tile",
        brand: "Somany",
        hsn: "69072300",
        gst: 18,
        short: "Glossy ceramic wall tile for bathrooms and kitchens, 300x600 mm",
        keywords: ["wall tile", "tile", "bathroom tile", "somany", "ceramic"],
        variants: [
          { sku: "TIL-SOM-WALL-300", name: "300x600 mm box", unit: UnitOfMeasure.BOX, mrp: rupees(720), price: rupees(590), cost: rupees(495), stock: 310 },
        ],
      },
    ],
  },
  {
    name: "Tools",
    slug: "tools",
    icon: "Wrench",
    products: [
      {
        name: "Bosch GSB 550 Impact Drill Kit",
        slug: "bosch-gsb-550-drill",
        brand: "Bosch",
        hsn: "84672900",
        gst: 18,
        short: "550 W reversible impact drill with 100-piece accessory set",
        keywords: ["drill", "drill machine", "bosch", "power tool", "impact drill"],
        specs: [["Power", "550 W"], ["Chuck", "13 mm"], ["No-load speed", "2800 rpm"]],
        variants: [
          { sku: "TLS-BSH-GSB550", name: "Kit", unit: UnitOfMeasure.SET, mrp: rupees(5299), price: rupees(4180), cost: rupees(3540), stock: 34 },
        ],
      },
      {
        name: "Taparia Steel Measuring Tape",
        slug: "taparia-measuring-tape",
        brand: "Taparia",
        hsn: "90178000",
        gst: 18,
        short: "Retractable steel tape with nylon coating and belt clip",
        keywords: ["tape", "measuring tape", "inch tape", "fita", "taparia"],
        variants: [
          { sku: "TLS-TAP-TAPE-5", name: "5 m", unit: UnitOfMeasure.PIECE, mrp: rupees(310), price: rupees(228), cost: rupees(184), stock: 260 },
          { sku: "TLS-TAP-TAPE-10", name: "10 m", unit: UnitOfMeasure.PIECE, mrp: rupees(560), price: rupees(412), cost: rupees(332), stock: 140 },
        ],
      },
      {
        name: "Stanley Claw Hammer",
        slug: "stanley-claw-hammer",
        brand: "Stanley",
        hsn: "82055900",
        gst: 18,
        short: "Forged steel claw hammer with fibreglass shaft",
        keywords: ["hammer", "hathoda", "claw hammer", "stanley", "tool"],
        variants: [
          { sku: "TLS-STN-HMR-500", name: "500 g", unit: UnitOfMeasure.PIECE, mrp: rupees(680), price: rupees(512), cost: rupees(415), stock: 95 },
        ],
      },
      {
        name: "Mason Trowel Stainless Steel",
        slug: "mason-trowel-ss",
        brand: "Generic",
        hsn: "82054000",
        gst: 18,
        short: "Stainless steel plastering trowel with wooden handle",
        keywords: ["trowel", "karni", "plaster", "mason tool"],
        variants: [
          { sku: "TLS-GEN-TRW-10", name: '10"', unit: UnitOfMeasure.PIECE, mrp: rupees(280), price: rupees(196), cost: rupees(152), stock: 180 },
        ],
      },
    ],
  },
  {
    name: "Bathroom Fittings",
    slug: "bathroom-fittings",
    icon: "ShowerHead",
    products: [
      {
        name: "Jaquar Continental Single Lever Basin Mixer",
        slug: "jaquar-continental-basin-mixer",
        brand: "Jaquar",
        hsn: "84818030",
        gst: 18,
        short: "Chrome single-lever basin mixer with 450 mm braided hoses",
        keywords: ["basin mixer", "tap", "nal", "bathroom tap", "jaquar", "mixer"],
        variants: [
          { sku: "BTH-JAQ-CON-BM", name: "Chrome", unit: UnitOfMeasure.PIECE, mrp: rupees(6800), price: rupees(5440), cost: rupees(4420), stock: 42 },
        ],
      },
      {
        name: "Hindware Overhead Shower",
        slug: "hindware-overhead-shower",
        brand: "Hindware",
        hsn: "84818030",
        gst: 18,
        short: "150 mm ABS rain shower with anti-clog silicone nozzles",
        keywords: ["shower", "fuhara", "overhead shower", "rain shower", "hindware"],
        variants: [
          { sku: "BTH-HIN-OHS-150", name: "150 mm round", unit: UnitOfMeasure.PIECE, mrp: rupees(1980), price: rupees(1520), cost: rupees(1230), stock: 76 },
        ],
      },
    ],
  },
  {
    name: "Kitchen Fittings",
    slug: "kitchen-fittings",
    icon: "CookingPot",
    products: [
      {
        name: "Hettich Soft-Close Drawer Slide",
        slug: "hettich-soft-close-slide",
        brand: "Hettich",
        hsn: "83024200",
        gst: 18,
        short: "Ball-bearing full-extension telescopic slide, pair",
        keywords: ["drawer slide", "channel", "hettich", "kitchen fitting", "soft close"],
        variants: [
          { sku: "KIT-HET-SLD-450", name: "450 mm pair", unit: UnitOfMeasure.PAIR, mrp: rupees(1240), price: rupees(940), cost: rupees(760), stock: 110 },
        ],
      },
      {
        name: "Stainless Steel Kitchen Sink Single Bowl",
        slug: "ss-kitchen-sink-single-bowl",
        brand: "Generic",
        hsn: "73241000",
        gst: 18,
        short: "304-grade stainless steel sink with drain board",
        keywords: ["sink", "kitchen sink", "basin", "steel sink"],
        variants: [
          { sku: "KIT-GEN-SNK-3718", name: "37x18 inch", unit: UnitOfMeasure.PIECE, mrp: rupees(4600), price: rupees(3480), cost: rupees(2820), stock: 38 },
        ],
      },
    ],
  },
  {
    name: "Sanitary",
    slug: "sanitary",
    icon: "Bath",
    products: [
      {
        name: "Hindware Wall-Mounted Water Closet",
        slug: "hindware-wall-mounted-wc",
        brand: "Hindware",
        hsn: "69101000",
        gst: 18,
        short: "Vitreous china wall-hung WC with soft-close seat cover",
        keywords: ["toilet", "wc", "commode", "seat", "sanitary", "hindware"],
        variants: [
          { sku: "SAN-HIN-WC-WM", name: "White", unit: UnitOfMeasure.PIECE, mrp: rupees(11200), price: rupees(8960), cost: rupees(7280), stock: 22 },
        ],
      },
      {
        name: "Cera Pedestal Wash Basin",
        slug: "cera-pedestal-wash-basin",
        brand: "Cera",
        hsn: "69101000",
        gst: 18,
        short: "Ceramic wash basin with full pedestal, white",
        keywords: ["wash basin", "basin", "sink", "cera", "sanitary"],
        variants: [
          { sku: "SAN-CER-WB-PED", name: "White", unit: UnitOfMeasure.SET, mrp: rupees(4300), price: rupees(3350), cost: rupees(2720), stock: 30 },
        ],
      },
    ],
  },
  {
    name: "PVC",
    slug: "pvc",
    icon: "CircleDashed",
    products: [
      {
        name: "Finolex PVC SWR Pipe",
        slug: "finolex-pvc-swr-pipe",
        brand: "Finolex",
        hsn: "39172390",
        gst: 18,
        short: "Soil, waste and rainwater pipe, 3 m length",
        keywords: ["pvc pipe", "swr", "drainage pipe", "paip", "finolex", "waste pipe"],
        variants: [
          { sku: "PVC-FIN-SWR-75", name: "75 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(620), price: rupees(496), cost: rupees(412), stock: 210 },
          { sku: "PVC-FIN-SWR-110", name: "110 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(1080), price: rupees(864), cost: rupees(718), stock: 145 },
        ],
      },
    ],
  },
  {
    name: "CPVC",
    slug: "cpvc",
    icon: "Waves",
    products: [
      {
        name: "Ashirvad CPVC Coupler",
        slug: "ashirvad-cpvc-coupler",
        brand: "Ashirvad",
        hsn: "39174000",
        gst: 18,
        short: "CPVC socket coupler for hot water lines",
        keywords: ["coupler", "cpvc fitting", "socket", "joint", "pipe fitting"],
        variants: [
          { sku: "CPV-ASH-CPL-15", name: '1/2"', unit: UnitOfMeasure.PIECE, mrp: rupees(42), price: rupees(31), cost: rupees(23), stock: 900 },
          { sku: "CPV-ASH-CPL-20", name: '3/4"', unit: UnitOfMeasure.PIECE, mrp: rupees(58), price: rupees(43), cost: rupees(32), stock: 650 },
        ],
      },
      {
        name: "CPVC Solvent Cement",
        slug: "cpvc-solvent-cement",
        brand: "Astral",
        hsn: "35069999",
        gst: 18,
        short: "Fast-setting solvent cement for CPVC joints",
        keywords: ["solvent", "cement", "glue", "adhesive", "cpvc", "pipe glue"],
        variants: [
          { sku: "CPV-AST-SOL-118", name: "118 ml", unit: UnitOfMeasure.PIECE, mrp: rupees(210), price: rupees(168), cost: rupees(134), stock: 320 },
        ],
      },
    ],
  },
  {
    name: "Fasteners",
    slug: "fasteners",
    icon: "Nut",
    products: [
      {
        name: "GI Hex Bolt with Nut",
        slug: "gi-hex-bolt-nut",
        brand: "Generic",
        hsn: "73181500",
        gst: 18,
        short: "Galvanised mild steel hex bolt with matching nut",
        keywords: ["bolt", "nut", "fastener", "screw", "hex bolt"],
        variants: [
          { sku: "FST-GEN-BOLT-M10", name: "M10 x 75 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(28), price: rupees(19), cost: rupees(14), stock: 2400 },
          { sku: "FST-GEN-BOLT-M12", name: "M12 x 100 mm", unit: UnitOfMeasure.PIECE, mrp: rupees(46), price: rupees(32), cost: rupees(24), stock: 1600 },
        ],
      },
      {
        name: "Self-Drilling Drywall Screw",
        slug: "self-drilling-drywall-screw",
        brand: "Generic",
        hsn: "73181400",
        gst: 18,
        short: "Phosphated bugle-head screw for gypsum board, 1000-piece box",
        keywords: ["screw", "peench", "drywall screw", "fastener"],
        variants: [
          { sku: "FST-GEN-SCR-25", name: "25 mm box", unit: UnitOfMeasure.BOX, mrp: rupees(390), price: rupees(288), cost: rupees(228), stock: 210 },
        ],
      },
    ],
  },
  {
    name: "Adhesives",
    slug: "adhesives",
    icon: "Blend",
    products: [
      {
        name: "Fevicol SH Synthetic Resin Adhesive",
        slug: "fevicol-sh-adhesive",
        brand: "Pidilite",
        hsn: "35069110",
        gst: 18,
        short: "General-purpose woodworking adhesive",
        keywords: ["fevicol", "adhesive", "glue", "gond", "wood glue"],
        variants: [
          { sku: "ADH-PID-SH-1", name: "1 kg", unit: UnitOfMeasure.KG, mrp: rupees(285), price: rupees(232), cost: rupees(190), stock: 260 },
          { sku: "ADH-PID-SH-5", name: "5 kg", unit: UnitOfMeasure.KG, mrp: rupees(1320), price: rupees(1080), cost: rupees(884), stock: 90 },
        ],
      },
      {
        name: "Birlanu Tough Tile Adhesive",
        slug: "birlanu-tile-adhesive",
        brand: "Birlanu",
        hsn: "32149010",
        gst: 18,
        short: "Polymer-modified cement-based tile adhesive for floor and wall",
        keywords: ["tile adhesive", "adhesive", "birlanu", "tile bond", "chipkane wala"],
        specs: [["Type", "Cement based, polymer modified"], ["Use", "Floor and wall tile"]],
        variants: [
          { sku: "ADH-BLN-TA-20", name: "20 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(560), price: rupees(455), cost: rupees(372), stock: 180 },
        ],
      },
      {
        name: "Birlanu Tilecolour Grout",
        slug: "birlanu-tile-grout",
        brand: "Birlanu",
        hsn: "32149010",
        gst: 18,
        short: "Coloured joint filler for tile gaps, stain and water resistant",
        keywords: ["grout", "joint filler", "tile grout", "birlanu", "masala"],
        variants: [
          { sku: "ADH-BLN-GR-1", name: "1 kg pack", unit: UnitOfMeasure.PIECE, mrp: rupees(180), price: rupees(142), cost: rupees(112), stock: 260 },
        ],
      },
      {
        name: "Birla HIL Wall Putty",
        slug: "birla-hil-wall-putty",
        brand: "Birla HIL",
        hsn: "32149010",
        gst: 18,
        short: "White cement based wall putty — the base coat before paint",
        keywords: ["putty", "wall putty", "birla", "hil", "safedi", "base coat"],
        variants: [
          { sku: "ADH-HIL-PUT-40", name: "40 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(1180), price: rupees(1020), cost: rupees(880), stock: 190 },
          { sku: "ADH-HIL-PUT-20", name: "20 kg bag", unit: UnitOfMeasure.BAG, mrp: rupees(620), price: rupees(540), cost: rupees(466), stock: 240 },
        ],
      },
      {
        name: "Dr. Fixit LW+ Waterproofing Compound",
        slug: "dr-fixit-lw-plus",
        brand: "Pidilite",
        hsn: "38245090",
        gst: 18,
        short: "Integral liquid waterproofing admixture for concrete and plaster",
        keywords: ["waterproofing", "dr fixit", "leakage", "seepage", "admixture"],
        variants: [
          { sku: "ADH-PID-LW-1", name: "1 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(180), price: rupees(146), cost: rupees(118), stock: 340 },
          { sku: "ADH-PID-LW-5", name: "5 litre", unit: UnitOfMeasure.LITRE, mrp: rupees(820), price: rupees(668), cost: rupees(542), stock: 120 },
        ],
      },
    ],
  },
  {
    name: "Water Tanks",
    slug: "water-tanks",
    icon: "Cylinder",
    products: [
      {
        name: "Astral Opto 3-Layer Water Tank",
        slug: "astral-opto-water-tank",
        brand: "Astral",
        hsn: "39251000",
        gst: 18,
        short: "Three-layer food-grade loft and overhead storage tank",
        keywords: ["tank", "water tank", "tanki", "storage tank", "astral", "overhead tank"],
        specs: [["Layers", "3"], ["Grade", "Food grade virgin plastic"], ["Fitting", "Ready inlet/outlet"]],
        variants: [
          { sku: "TNK-AST-500", name: "500 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(4800), price: rupees(3850), cost: rupees(3180), stock: 24 },
          { sku: "TNK-AST-1000", name: "1000 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(8600), price: rupees(6900), cost: rupees(5700), stock: 18 },
          { sku: "TNK-AST-2000", name: "2000 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(16400), price: rupees(13100), cost: rupees(10800), stock: 8 },
        ],
      },
      {
        name: "Plasto Water Storage Tank",
        slug: "plasto-water-storage-tank",
        brand: "Plasto",
        hsn: "39251000",
        gst: 18,
        short: "Double-layer overhead water tank",
        keywords: ["tank", "water tank", "tanki", "plasto", "storage"],
        variants: [
          { sku: "TNK-PLS-500", name: "500 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(4200), price: rupees(3350), cost: rupees(2760), stock: 20 },
          { sku: "TNK-PLS-1000", name: "1000 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(7600), price: rupees(6080), cost: rupees(5020), stock: 14 },
        ],
      },
    ],
  },
  {
    name: "Manhole Covers & Precast",
    slug: "manhole-covers-precast",
    icon: "CircleDot",
    products: [
      {
        name: "Wallmont FRP Manhole Cover",
        slug: "wallmont-frp-manhole-cover",
        brand: "Wallmont",
        hsn: "39259090",
        gst: 18,
        short: "Fibre-reinforced polymer manhole cover with frame — rustproof and light to lift",
        keywords: ["manhole cover", "chamber cover", "dhakkan", "frp cover", "wallmont", "drain cover"],
        specs: [["Material", "FRP"], ["Colour", "Grey"], ["Advantage", "No scrap value, so it does not get stolen"]],
        variants: [
          { sku: "MHC-WAL-1212", name: '12" x 12"', unit: UnitOfMeasure.PIECE, mrp: rupees(720), price: rupees(560), cost: rupees(448), stock: 40 },
          { sku: "MHC-WAL-1818", name: '18" x 18"', unit: UnitOfMeasure.PIECE, mrp: rupees(1240), price: rupees(980), cost: rupees(784), stock: 28 },
          { sku: "MHC-WAL-2424", name: '24" x 24"', unit: UnitOfMeasure.PIECE, mrp: rupees(1980), price: rupees(1560), cost: rupees(1250), stock: 22 },
        ],
      },
      {
        name: "RCC Precast Chamber Ring",
        slug: "rcc-precast-chamber-ring",
        brand: "Generic",
        hsn: "68101190",
        gst: 18,
        short: "Reinforced concrete circular chamber ring for drainage pits",
        keywords: ["chamber ring", "rcc ring", "precast", "manhole ring", "drainage"],
        variants: [
          { sku: "PRE-GEN-RING-600", name: "600 mm dia", unit: UnitOfMeasure.PIECE, mrp: rupees(1350), price: rupees(1080), cost: rupees(880), stock: 16 },
        ],
      },
      {
        name: "Precast Concrete Kerb Section",
        slug: "precast-concrete-kerb",
        brand: "Generic",
        hsn: "68101190",
        gst: 18,
        short: "Precast kerb and edging section for driveways and paths",
        keywords: ["kerb", "curb", "precast", "concrete slab", "edging"],
        variants: [
          { sku: "PRE-GEN-KERB-STD", name: "Standard section", unit: UnitOfMeasure.PIECE, mrp: rupees(420), price: rupees(330), cost: rupees(265), stock: 60 },
        ],
      },
    ],
  },
  {
    name: "Safety Equipment",
    slug: "safety-equipment",
    icon: "HardHat",
    products: [
      {
        name: "Karam Safety Helmet",
        slug: "karam-safety-helmet",
        brand: "Karam",
        hsn: "65061010",
        gst: 18,
        short: "HDPE industrial helmet with ratchet harness, IS 2925 certified",
        keywords: ["helmet", "safety helmet", "topi", "hard hat", "ppe"],
        variants: [
          { sku: "SAF-KAR-HLM-Y", name: "Yellow", unit: UnitOfMeasure.PIECE, mrp: rupees(420), price: rupees(312), cost: rupees(248), stock: 180 },
        ],
      },
      {
        name: "Nitrile Coated Safety Gloves",
        slug: "nitrile-safety-gloves",
        brand: "Generic",
        hsn: "61161000",
        gst: 18,
        short: "Cut-resistant gloves with nitrile palm coating",
        keywords: ["gloves", "dastane", "safety gloves", "hand protection", "ppe"],
        variants: [
          { sku: "SAF-GEN-GLV-L", name: "Large pair", unit: UnitOfMeasure.PAIR, mrp: rupees(140), price: rupees(98), cost: rupees(74), stock: 420 },
        ],
      },
    ],
  },
  {
    name: "Agriculture",
    slug: "agriculture",
    icon: "Sprout",
    products: [
      {
        name: "HDPE Irrigation Lay Flat Pipe",
        slug: "hdpe-lay-flat-pipe",
        brand: "Generic",
        hsn: "39172390",
        gst: 18,
        short: "Flexible lay-flat delivery pipe for field irrigation, 30 m roll",
        keywords: ["irrigation pipe", "lay flat", "hdpe", "farm pipe", "kheti"],
        variants: [
          { sku: "AGR-GEN-LFP-63", name: "63 mm x 30 m", unit: UnitOfMeasure.ROLL, mrp: rupees(2100), price: rupees(1680), cost: rupees(1380), stock: 65 },
        ],
      },
      {
        name: "Knapsack Manual Sprayer",
        slug: "knapsack-manual-sprayer",
        brand: "Generic",
        hsn: "84242000",
        gst: 12,
        short: "16 litre lever-operated back-mounted sprayer",
        keywords: ["sprayer", "pump", "spray machine", "kheti", "agriculture"],
        variants: [
          { sku: "AGR-GEN-SPR-16", name: "16 litre", unit: UnitOfMeasure.PIECE, mrp: rupees(1850), price: rupees(1420), cost: rupees(1150), stock: 48 },
        ],
      },
    ],
  },
  {
    name: "Industrial",
    slug: "industrial",
    icon: "Factory",
    products: [
      {
        name: "Crompton Mini Monoblock Pump",
        slug: "crompton-mini-monoblock-pump",
        brand: "Crompton",
        hsn: "84137010",
        gst: 18,
        short: "1 HP single-phase monoblock water pump with cast iron body",
        keywords: ["pump", "motor", "water pump", "monoblock", "crompton"],
        specs: [["Power", "1 HP"], ["Head", "Up to 25 m"], ["Outlet", '1"']],
        variants: [
          { sku: "IND-CRM-PMP-1HP", name: "1 HP", unit: UnitOfMeasure.PIECE, mrp: rupees(6400), price: rupees(5120), cost: rupees(4180), stock: 26 },
        ],
      },
      {
        name: "Welding Electrode E6013",
        slug: "welding-electrode-e6013",
        brand: "Generic",
        hsn: "83111000",
        gst: 18,
        short: "Mild steel arc welding rod, 5 kg packet",
        keywords: ["welding rod", "electrode", "welding", "rod"],
        variants: [
          { sku: "IND-GEN-WLD-3.15", name: "3.15 mm x 5 kg", unit: UnitOfMeasure.BOX, mrp: rupees(680), price: rupees(538), cost: rupees(438), stock: 140 },
        ],
      },
    ],
  },
];

/* ── Search synonyms ──────────────────────────────────────────────────────── */
/**
 * The Hinglish and trade-slang layer. This is what makes "bori" find cement and
 * "bathroom pipe" find CPVC — the retrieval layer ORs these into the tsquery.
 */
const SYNONYMS: Array<[string, string[]]> = [
  ["bori", ["cement", "bag", "cement bag"]],
  ["sariya", ["tmt", "steel bar", "reinforcement", "rod"]],
  ["paip", ["pipe", "tube"]],
  ["bathroom pipe", ["cpvc", "pvc", "elbow", "pipe fitting", "plumbing"]],
  ["kohni", ["elbow", "bend", "fitting"]],
  ["nal", ["tap", "faucet", "mixer", "stop cock"]],
  ["rang", ["paint", "emulsion", "enamel"]],
  ["safedi", ["putty", "wall putty", "whitewash"]],
  ["lakdi", ["plywood", "board", "wood"]],
  ["farsi", ["tile", "floor tile", "vitrified"]],
  ["peench", ["screw", "fastener"]],
  ["hathoda", ["hammer"]],
  ["karni", ["trowel"]],
  ["tar", ["wire", "cable", "binding wire"]],
  ["topi", ["helmet", "safety helmet"]],
  ["dastane", ["gloves", "safety gloves"]],
  ["fuhara", ["shower", "overhead shower"]],
  ["gond", ["adhesive", "glue", "fevicol"]],
  ["seepage", ["waterproofing", "leakage", "damp"]],
  ["commode", ["water closet", "wc", "toilet seat"]],
  ["tanki", ["tank", "water tank", "storage tank"]],
  ["dhakkan", ["manhole cover", "chamber cover", "cover"]],
  ["chipkane wala", ["adhesive", "tile adhesive", "glue"]],
  ["masala", ["grout", "joint filler"]],
];

/* ── Seed ─────────────────────────────────────────────────────────────────── */

async function main() {
  const plan = await prisma.plan.upsert({
    where: { tier: PlanTier.GROWTH },
    update: {},
    create: {
      tier: PlanTier.GROWTH,
      name: "Growth",
      priceMonthly: 499900,
      priceYearly: 4999000,
      maxProducts: 10000,
      maxOrders: 5000,
      maxUsers: 15,
      maxWarehouses: 5,
      maxStorageMb: 20480,
      aiCredits: 5000,
      features: { customDomain: true, whatsapp: true, aiQuotes: true },
    },
  });

  /**
   * Rename the original demo tenant in place rather than creating a second one.
   *
   * Creating a new tenant here would mint a new id, orphan every product and
   * order already seeded against the old one, and silently break
   * NEXT_PUBLIC_TENANT_ID in apps/web/.env.local. Renaming keeps the id stable.
   */
  const legacy = await prisma.tenant.findUnique({ where: { slug: "agarwal-hardware" } });
  if (legacy) {
    await prisma.tenant.update({
      where: { id: legacy.id },
      data: { slug: "shree-luxmi-hardware" },
    });
  }

  const tenant = await prisma.tenant.upsert({
    where: { slug: "shree-luxmi-hardware" },
    // `update` is populated so re-running the seed corrects the shop details
    // rather than leaving whatever was there first.
    update: {
      name: "Shree Luxmi Sanitary & Hardware",
      phone: "8826835746",
    },
    create: {
      slug: "shree-luxmi-hardware",
      name: "Shree Luxmi Sanitary & Hardware",
      legalName: "Shree Luxmi Sanitary & Hardware",
      // ⚠️ Placeholder — replace with the shop's real email once known.
      email: "owner@shreeluxmihardware.in",
      phone: "8826835746",
      /**
       * ⚠️ VERIFY BOTH OF THESE BEFORE BILLING ANYONE.
       *
       * `stateCode` decides whether an invoice charges CGST+SGST or IGST, so a
       * wrong value produces wrong tax on every bill. 07 is Delhi — a guess from
       * the photos, not something I could read. `gstin` is left null because
       * inventing a GSTIN would put a fake number on a real invoice.
       */
      gstin: null,
      stateCode: "07",
      city: "",
      state: "Delhi",
      pincode: "",
      settings: { create: { invoicePrefix: "INV", orderPrefix: "ORD" } },
      subscription: {
        create: {
          planId: plan.id,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 864e5),
        },
      },
    },
  });
  const tenantId = tenant.id;

  // Tax rates — the catalogue spans 12%, 18% and 28% (cement is 28%).
  const taxRates = new Map<number, string>();
  for (const [rate, hsn, isDefault] of [[12, "8539", false], [18, "6810", true], [28, "2523", false]] as const) {
    const tr = await prisma.taxRate.upsert({
      where: { tenantId_name: { tenantId, name: `GST ${rate}%` } },
      update: {},
      create: { tenantId, name: `GST ${rate}%`, ratePercent: rate, hsnCode: hsn, isDefault },
    });
    taxRates.set(rate, tr.id);
  }

  const warehouse = await prisma.warehouse.upsert({
    where: { tenantId_code: { tenantId, code: "MAIN" } },
    update: {},
    create: { tenantId, name: "Main Godown", code: "MAIN", isDefault: true, stateCode: "08" },
  });

  // Brands, deduplicated across the catalogue.
  const brandNames = [...new Set(CATEGORIES.flatMap((c) => c.products.map((p) => p.brand)))];
  const brands = new Map<string, string>();
  for (const name of brandNames) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const b = await prisma.brand.upsert({
      where: { tenantId_slug: { tenantId, slug } },
      update: {},
      create: { tenantId, name, slug },
    });
    brands.set(name, b.id);
  }

  let productCount = 0;
  let variantCount = 0;
  /**
   * Order lines snapshot the product they were sold as — name, SKU, unit, MRP —
   * so a later rename or repricing never rewrites history. That means the seed
   * has to carry those values, not just a variant id.
   */
  const allVariants: Array<{
    id: string;
    price: number;
    cost: number;
    mrp: number;
    productName: string;
    variantName: string;
    sku: string;
    unit: UnitOfMeasure;
    gst: number;
  }> = [];

  for (const [catIndex, cat] of CATEGORIES.entries()) {
    const category = await prisma.category.upsert({
      where: { tenantId_slug: { tenantId, slug: cat.slug } },
      update: {},
      create: {
        tenantId,
        name: cat.name,
        slug: cat.slug,
        path: cat.slug,
        iconName: cat.icon,
        sortOrder: catIndex,
        isFeatured: catIndex < 8,
        description: `${cat.name} — trade-grade stock, GST invoiced, delivered across Jaipur.`,
      },
    });

    for (const p of cat.products) {
      const existing = await prisma.product.findFirst({
        where: { tenantId, slug: p.slug },
        include: { variants: true },
      });

      const product =
        existing ??
        (await prisma.product.create({
          data: {
            tenantId,
            name: p.name,
            slug: p.slug,
            categoryId: category.id,
            brandId: brands.get(p.brand)!,
            taxRateId: taxRates.get(p.gst)!,
            hsnCode: p.hsn,
            status: ProductStatus.ACTIVE,
            shortDescription: p.short,
            searchKeywords: p.keywords,
            isFeatured: productCount % 7 === 0,
            specifications: p.specs
              ? { create: p.specs.map(([name, value], i) => ({ name, value, sortOrder: i })) }
              : undefined,
            variants: {
              create: p.variants.map((v, i) => ({
                tenantId,
                sku: v.sku,
                name: v.name,
                costPrice: v.cost,
                mrp: v.mrp,
                sellingPrice: v.price,
                unit: v.unit,
                isDefault: i === 0,
                // Threshold lives on the variant, not the stock row: it is a
                // property of the SKU, not of one warehouse's shelf.
                lowStockThreshold: Math.max(10, Math.round(v.stock * 0.15)),
              })),
            },
          },
          include: { variants: true },
        }));

      if (!existing) productCount += 1;

      // Stock, always through the ledger — never a bare stock_items insert.
      for (const variant of product.variants) {
        const spec = p.variants.find((v) => v.sku === variant.sku);
        if (!spec) continue;
        variantCount += 1;
        allVariants.push({
          id: variant.id,
          price: variant.sellingPrice,
          cost: variant.costPrice,
          mrp: variant.mrp,
          productName: p.name,
          variantName: variant.name,
          sku: variant.sku,
          unit: spec.unit,
          gst: p.gst,
        });

        const has = await prisma.stockItem.findFirst({
          where: { tenantId, variantId: variant.id, warehouseId: warehouse.id },
        });
        if (has) continue;

        await prisma.$transaction(async (tx) => {
          const item = await tx.stockItem.create({
            data: {
              tenantId,
              variantId: variant.id,
              warehouseId: warehouse.id,
              quantity: spec.stock,
            },
          });
          await tx.stockMovement.create({
            data: {
              tenantId,
              variantId: variant.id,
              warehouseId: warehouse.id,
              type: StockMovementType.OPENING_BALANCE,
              quantity: spec.stock,
              balanceAfter: item.quantity,
              unitCost: spec.cost,
              referenceType: "SEED",
              notes: "Opening balance",
            },
          });
        });
      }
    }
  }

  // ── Search synonyms ──────────────────────────────────────────────────────
  for (const [term, synonyms] of SYNONYMS) {
    await prisma.searchSynonym.upsert({
      where: { tenantId_term_locale: { tenantId, term, locale: "en" } },
      update: { synonyms },
      create: { tenantId, term, synonyms },
    });
  }

  // ── People ───────────────────────────────────────────────────────────────
  const passwordHash = await hash("Password123!", argonOptions);

  const staff: Array<[string, string, string, UserRole]> = [
    ["owner@shreeluxmi.in", "Rajesh", "Agarwal", UserRole.ADMIN],
    ["sales@shreeluxmi.in", "Priya", "Sharma", UserRole.SALES_MANAGER],
    ["godown@shreeluxmi.in", "Mahesh", "Kumar", UserRole.WAREHOUSE_STAFF],
    ["delivery@shreeluxmi.in", "Suresh", "Yadav", UserRole.DELIVERY_PARTNER],
  ];

  for (const [email, firstName, lastName, role] of staff) {
    const user = await prisma.user.upsert({
      where: { email },
      // Reset the password on re-run. With `update: {}` a user left over from an
      // earlier seed keeps its old hash, so the credentials this script prints
      // silently do not work — which is worse than not seeding the user at all.
      update: { passwordHash },
      create: { email, firstName, lastName, passwordHash, emailVerifiedAt: new Date() },
    });
    await prisma.membership.upsert({
      where: { userId_tenantId: { userId: user.id, tenantId } },
      // Same reason as the password: a membership left over from an earlier
      // seed keeps its old role, so a "customer" account can silently still be
      // an admin — which quietly invalidates any RBAC you then try to look at.
      update: { role, status: MembershipStatus.ACTIVE },
      create: { tenantId, userId: user.id, role, status: MembershipStatus.ACTIVE },
    });
  }

  // Contractor price tier — the B2B pricing story, 8% off list.
  const tier = await prisma.priceTier.upsert({
    where: { tenantId_name: { tenantId, name: "Contractor" } },
    update: {},
    create: {
      tenantId,
      name: "Contractor",
      description: "Negotiated rates for registered contractors",
      defaultDiscountPercent: 8,
    },
  });

  const customers: Array<[string, string, string, string, boolean]> = [
    ["rakesh@test.in", "Rakesh", "Builders", "CUST-0001", true],
    ["meena@test.in", "Meena", "Interiors", "CUST-0002", true],
    ["vikram@test.in", "Vikram", "Constructions", "CUST-0003", false],
  ];

  const customerMemberships: string[] = [];
  for (const [email, firstName, lastName, code, isContractor] of customers) {
    const user = await prisma.user.upsert({
      where: { email },
      // Reset the password on re-run. With `update: {}` a user left over from an
      // earlier seed keeps its old hash, so the credentials this script prints
      // silently do not work — which is worse than not seeding the user at all.
      update: { passwordHash },
      create: { email, firstName, lastName, passwordHash, emailVerifiedAt: new Date() },
    });
    const membership = await prisma.membership.upsert({
      where: { userId_tenantId: { userId: user.id, tenantId } },
      update: { role: UserRole.CUSTOMER, status: MembershipStatus.ACTIVE },
      create: { tenantId, userId: user.id, role: UserRole.CUSTOMER, status: MembershipStatus.ACTIVE },
    });
    customerMemberships.push(membership.id);

    await prisma.customerProfile.upsert({
      where: { membershipId: membership.id },
      update: {},
      create: {
        tenantId,
        membershipId: membership.id,
        code,
        companyName: `${firstName} ${lastName}`,
        creditLimit: isContractor ? rupees(200000) : 0,
        creditDays: isContractor ? 30 : 0,
        priceTierId: isContractor ? tier.id : null,
      },
    });
  }

  // ── Historical orders, so the dashboard has a shape ──────────────────────
  // Written directly rather than through the order service: the service reserves
  // and deducts stock, and back-dating 24 orders through it would produce a
  // ledger that says every one of them shipped today.
  // Guard on "has the demo history already been written", not "is the table
  // empty" — a dev database usually has a few orders left over from manual
  // testing, and those must neither block the seed nor have their numbers
  // reused. Numbering therefore continues past whatever is already there.
  const existingOrders = await prisma.order.count({ where: { tenantId } });
  const numberOffset = existingOrders;

  if (existingOrders < 10 && allVariants.length > 0) {
    const statuses = [
      OrderStatus.DELIVERED, OrderStatus.DELIVERED, OrderStatus.DELIVERED,
      OrderStatus.DISPATCHED, OrderStatus.PACKED, OrderStatus.CONFIRMED, OrderStatus.PENDING,
    ];

    for (let i = 0; i < 24; i += 1) {
      const daysAgo = Math.floor((i / 24) * 75);
      const placedAt = new Date(Date.now() - daysAgo * 864e5);
      const status = statuses[i % statuses.length]!;
      const membershipId = customerMemberships[i % customerMemberships.length]!;

      // 1–4 distinct line items drawn deterministically from the catalogue.
      const lineCount = (i % 4) + 1;
      const lines = Array.from({ length: lineCount }, (_, k) => {
        const v = allVariants[(i * 7 + k * 13) % allVariants.length]!;
        const qty = [1, 2, 5, 10, 20, 50][(i + k) % 6]!;
        return { v, qty };
      });

      let subtotal = 0;
      let taxTotal = 0;
      const items = lines.map(({ v, qty }) => {
        const lineTotal = v.price * qty;
        const tax = Math.round((lineTotal * v.gst) / 100);
        subtotal += lineTotal;
        taxTotal += tax;
        // Intra-state (Rajasthan → Rajasthan), so tax splits CGST/SGST. The
        // half is computed once and the remainder given to SGST — rounding each
        // half independently is what makes CGST+SGST differ from IGST by a paisa.
        const half = Math.round(tax / 2);
        return {
          variantId: v.id,
          productName: v.productName,
          variantName: v.variantName,
          sku: v.sku,
          unit: v.unit,
          quantity: qty,
          unitPrice: v.price,
          mrp: v.mrp,
          taxPercent: v.gst,
          cgstAmount: half,
          sgstAmount: tax - half,
          igstAmount: 0,
          taxAmount: tax,
          totalAmount: lineTotal + tax,
        };
      });

      await prisma.order.create({
        data: {
          tenantId,
          membershipId,
          orderNumber: `ORD/2026-27/${String(numberOffset + i + 1).padStart(5, "0")}`,
          status,
          subtotal,
          taxableAmount: subtotal,
          taxAmount: taxTotal,
          totalAmount: subtotal + taxTotal,
          paidAmount: status === OrderStatus.DELIVERED ? subtotal + taxTotal : 0,
          paymentStatus:
            status === OrderStatus.DELIVERED ? PaymentStatus.PAID : PaymentStatus.PENDING,
          // Contractors buy on credit, walk-in customers pay on delivery — the
          // mix the receivables report is there to show.
          paymentMethod:
            i % 3 === 2 ? PaymentMethod.CASH_ON_DELIVERY : PaymentMethod.CREDIT,
          // Order-level GST totals mirror the sum of the lines.
          cgstAmount: items.reduce((s, it) => s + it.cgstAmount, 0),
          sgstAmount: items.reduce((s, it) => s + it.sgstAmount, 0),
          igstAmount: 0,
          createdAt: placedAt,
          updatedAt: placedAt,
          items: { create: items },
        },
      });
    }
  }

  const totals = {
    tenantId,
    categories: CATEGORIES.length,
    brands: brandNames.length,
    products: await prisma.product.count({ where: { tenantId } }),
    variants: await prisma.productVariant.count({ where: { tenantId } }),
    synonyms: SYNONYMS.length,
    orders: await prisma.order.count({ where: { tenantId } }),
    logins: {
      admin: "owner@shreeluxmi.in",
      sales: "sales@shreeluxmi.in",
      warehouse: "godown@shreeluxmi.in",
      customer: "rakesh@test.in",
      password: "Password123!",
    },
  };
  console.log(JSON.stringify(totals, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
