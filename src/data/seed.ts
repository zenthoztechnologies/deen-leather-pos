import type { Category, MeasurementUnit, Outlet, Product, Settings, StoreData } from '../types/pos';
import { DEFAULT_CONVERSION_SETTINGS } from '../lib/conversions';

export const STORE_VERSION = 5;

export const OUTLETS: Outlet[] = [
  {
    id: 'store-kcc',
    name: 'Deen Leather – D. S. Senanayake Veediya',
    shortName: 'Deen Leather',
    brand: 'Deen Leather',
    code: 'DSV',
    address: '128 A9 (D. S. Senanayake Veediya), Kandy',
    phone: '081 222 4806',
    vatRegNo: '104889237001',
  },
  {
    id: 'store-katugastota',
    name: 'Liberty Rexine – Katugastota Road',
    brand: 'Liberty Rexine',
    shortName: 'Liberty Rexine',
    code: 'KTG',
    address: 'No. 88, Katugastota Road, Kandy',
    phone: '+94 81 221 4455',
    vatRegNo: '104889237002',
  },
  {
    id: 'store-warehouse',
    name: 'Leather House Warehouse, Mawilmada',
    shortName: 'Mawilmada Warehouse',
    code: 'WH',
    address: 'Mawilmada Industrial Zone, Kandy',
    phone: '+94 81 223 9900',
    vatRegNo: '104889237000',
    isWarehouse: true,
  },
];

// Representative photo for each product (files in public/products, credits in CREDITS.md).
const PRODUCT_PHOTO: Record<string, string> = {
  'prd-uph-001': 'leatherette', 'prd-uph-002': 'velvet', 'prd-uph-003': 'suede', 'prd-uph-004': 'quilted',
  'prd-uph-005': 'linen', 'prd-uph-006': 'damask', 'prd-uph-007': 'chesterfield', 'prd-uph-008': 'mesh',
  'prd-uph-009': 'chenille', 'prd-uph-010': 'outdoor',
  'prd-uph-013': 'floral', 'prd-uph-015': 'canvas', 'prd-uph-016': 'corduroy',
  'prd-uph-017': 'fur', 'prd-uph-018': 'nonwoven', 'prd-uph-019': 'stretch', 'prd-uph-020': 'nonwoven2',
  'prd-cpt-021': 'grass1', 'prd-cpt-022': 'grass2', 'prd-cpt-023': 'grass3',
  'prd-cpt-026': 'felt', 'prd-cpt-027': 'loop',
  'prd-cpt-029': 'pvcfloor', 'prd-cpt-030': 'rubber', 'prd-cpt-031': 'kitchenmat', 'prd-cpt-032': 'entrance',
  'prd-cpt-034': 'coir', 'prd-cpt-035': 'woodvinyl', 'prd-cpt-036': 'prayer',
  'prd-cpt-037': 'shag', 'prd-cpt-038': 'clearvinyl',
  'prd-aut-039': 'carseat', 'prd-aut-040': 'carseat2', 'prd-aut-041': 'carbon', 'prd-aut-042': 'bikeseat',
  'prd-aut-044': 'headliner', 'prd-aut-046': 'steering',
  'prd-aut-047': 'crocodile', 'prd-aut-050': 'insulation',
  'prd-aut-051': 'dashboard',
  'prd-gen-053': 'hide', 'prd-gen-054': 'vegtan',
  'prd-gen-057': 'suedeleather',
  'prd-gen-061': 'snake', 'prd-gen-064': 'metallic',
  'prd-fom-065': 'foam',
  'prd-fom-070': 'memoryfoam', 'prd-fom-071': 'wadding',
  'prd-fom-073': 'acoustic',
  'prd-zip-075': 'zippermetal', 'prd-zip-076': 'zipper', 'prd-zip-078': 'zipperroll',
  'prd-zip-083': 'strap',
  'prd-clp-085': 'helmet', 'prd-clp-086': 'dring', 'prd-clp-087': 'curtainhook',
  'prd-clp-089': 'curtaintape', 'prd-clp-090': 'eyelet', 'prd-clp-091': 'spring',
  'prd-clp-093': 'webbing', 'prd-clp-094': 'jute', 'prd-clp-095': 'snap', 'prd-clp-096': 'rivet',
  'prd-clp-098': 'buckle',
  'prd-adh-099': 'glue', 'prd-adh-100': 'gluetin', 'prd-adh-101': 'spray', 'prd-adh-102': 'cement',
  'prd-adh-103': 'thread', 'prd-adh-104': 'thread2', 'prd-adh-105': 'waxthread', 'prd-adh-106': 'punch',
  'prd-adh-107': 'knife', 'prd-adh-108': 'shears', 'prd-adh-109': 'staples', 'prd-adh-110': 'mallet',
};

/** Built-in products withdrawn because they shared a photo with another product; dropped from saved data too. */
export const RETIRED_PRODUCT_IDS = new Set(['prd-uph-011', 'prd-uph-012', 'prd-uph-014', 'prd-cpt-024', 'prd-cpt-025', 'prd-cpt-028', 'prd-cpt-033', 'prd-aut-043', 'prd-aut-045', 'prd-aut-048', 'prd-aut-049', 'prd-aut-052', 'prd-gen-055', 'prd-gen-056', 'prd-gen-058', 'prd-gen-059', 'prd-gen-060', 'prd-gen-062', 'prd-gen-063', 'prd-fom-066', 'prd-fom-067', 'prd-fom-068', 'prd-fom-069', 'prd-fom-072', 'prd-fom-074', 'prd-zip-077', 'prd-zip-079', 'prd-zip-080', 'prd-zip-081', 'prd-zip-082', 'prd-zip-084', 'prd-clp-088', 'prd-clp-092', 'prd-clp-097']);

export const productPhoto = (id: string) => (PRODUCT_PHOTO[id] ? `/products/${PRODUCT_PHOTO[id]}.jpg` : undefined);

const P = (
  id: string,
  name: string,
  brand: string,
  barcode: string,
  category: Category,
  materialType: string,
  colour: string | undefined,
  baseUnit: MeasurementUnit,
  isLengthBased: boolean,
  price: number,
  costPrice: number,
  image: string,
  packQuantity?: number
): Product => ({
  id,
  name,
  brand,
  barcode,
  category,
  materialType,
  colour,
  baseUnit,
  isLengthBased,
  price,
  costPrice,
  taxRate: 0, // In Sri Lanka leather retail trade is typically net cash/card without mandatory retail VAT surcharge
  image,
  stock: { 'store-kcc': 0, 'store-katugastota': 0, 'store-warehouse': 0 },
  packQuantity,
  imageUrl: productPhoto(id),
});

export const PRODUCTS: Product[] = [
  // --- Upholstery & Sofa Materials (17 products) ---
  P('prd-uph-001', 'Italian Grain Sofa Leatherette', 'Deen Milano', '793501001001', 'Upholstery & Sofa', 'PU Synthetic Leather', 'Tan Brown', 'meter', true, 2450, 1600, ''),
  P('prd-uph-002', 'Turkish Velvet Sofa Fabric', 'Bursa Textiles', '793501001002', 'Upholstery & Sofa', 'Micro-Velvet Polyester', 'Royal Navy', 'meter', true, 2800, 1850, ''),
  P('prd-uph-003', 'Premium Suede Microfiber', 'SoftTouch Euro', '793501001003', 'Upholstery & Sofa', 'Brushed Microfiber', 'Mocha Beige', 'meter', true, 2200, 1400, ''),
  P('prd-uph-004', 'Diamond Quilted Sofa Vinyl', 'Deen Craft', '793501001004', 'Upholstery & Sofa', 'Padded Rexine Vinyl', 'Charcoal Black', 'meter', true, 3100, 2100, ''),
  P('prd-uph-005', 'Heavy Linen Texture Sofa Cloth', 'Nordic Weave', '793501001005', 'Upholstery & Sofa', 'Poly-Linen Blend', 'Oatmeal Ivory', 'meter', true, 2600, 1750, ''),
  P('prd-uph-006', 'Jacquard Damask Sofa Fabric', 'Royal Heritage', '793501001006', 'Upholstery & Sofa', 'Woven Damask', 'Antique Gold', 'meter', true, 3400, 2250, ''),
  P('prd-uph-007', 'Chesterfield Antique Rexine', 'Vintage Hide Co', '793501001007', 'Upholstery & Sofa', 'Distressed PVC Rexine', 'Oxblood Red', 'meter', true, 2750, 1800, ''),
  P('prd-uph-008', 'Breathable Cushion Air Mesh', 'Apex Textile', '793501001008', 'Upholstery & Sofa', '3D Spacer Mesh', 'Slate Grey', 'meter', true, 1950, 1250, ''),
  P('prd-uph-009', 'Chenille Soft Touch Sofa Cloth', 'Belgian Loom', '793501001009', 'Upholstery & Sofa', 'Chenille Yarn', 'Warm Taupe', 'meter', true, 2900, 1900, ''),
  P('prd-uph-010', 'Waterproof Outdoor Marine Fabric', 'SunGuard Heavy', '793501001010', 'Upholstery & Sofa', 'Acrylic Solution Dyed', 'Forest Green', 'meter', true, 3800, 2600, ''),
  P('prd-uph-013', 'Embossed Floral Upholstery', 'Damascus Arts', '793501001013', 'Upholstery & Sofa', 'Embossed Brocade', 'Silver Grey', 'meter', true, 3200, 2150, ''),
  P('prd-uph-015', 'Heavy 16oz Cotton Canvas', 'Lanka Mill', '793501001015', 'Upholstery & Sofa', '100% Cotton Canvas', 'Natural Khaki', 'meter', true, 1850, 1200, ''),
  P('prd-uph-016', 'Corduroy Wide Rib Sofa Fabric', 'Retro Comfort', '793501001016', 'Upholstery & Sofa', 'Heavy Ribbed Corduroy', 'Mustard Yellow', 'meter', true, 2400, 1600, ''),
  P('prd-uph-017', 'Faux Fur Cushion Blanket Fabric', 'Arctic Plush', '793501001017', 'Upholstery & Sofa', 'Synthetic Fur', 'Snow White', 'meter', true, 3600, 2400, ''),
  P('prd-uph-018', 'Black Spunbond Dust Under-cover', 'ProtectSpun', '793501001018', 'Upholstery & Sofa', 'Non-Woven Polypropylene', 'Jet Black', 'meter', true, 380, 210, ''),
  P('prd-uph-019', 'Elasticated Stretch Sofa Fabric', 'FlexFit Upholstery', '793501001019', 'Upholstery & Sofa', 'Spandex Jacquard', 'Steel Blue', 'meter', true, 2100, 1350, ''),
  P('prd-uph-020', 'Anti-Scratch Pet Friendly Cloth', 'ClawProof Tech', '793501001020', 'Upholstery & Sofa', 'Micro-Denier Bonded', 'Graphite Grey', 'meter', true, 3950, 2700, ''),

  // --- Carpets & Mats (14 products) ---
  P('prd-cpt-021', 'Grass Carpet 10mm (Landscape Green)', 'Royal Turf Green', '793501002021', 'Carpets & Mats', 'UV Synthetic Polypropylene', 'Natural Green', 'meter', true, 1850, 1150, ''),
  P('prd-cpt-022', 'Grass Carpet 15mm Dense Lawn', 'Royal Turf Green', '793501002022', 'Carpets & Mats', 'Dense Monofilament', 'Emerald Green', 'meter', true, 2400, 1550, ''),
  P('prd-cpt-023', 'Grass Carpet 25mm Spring Luxury', 'Verde Premier', '793501002023', 'Carpets & Mats', 'Four-Tone Spring Yarn', 'Lush Forest', 'meter', true, 3650, 2450, ''),
  P('prd-cpt-026', 'Needle Punch Exhibition Carpet (Red)', 'ExpoFlex Lanka', '793501002026', 'Carpets & Mats', 'Non-Woven Felt', 'VIP Red', 'meter', true, 850, 520, ''),
  P('prd-cpt-027', 'Needle Punch Exhibition Carpet (Grey)', 'ExpoFlex Lanka', '793501002027', 'Carpets & Mats', 'Non-Woven Felt', 'Charcoal Grey', 'meter', true, 850, 520, ''),
  P('prd-cpt-029', 'Heavy Duty Diamond PVC Flooring', 'Duragrip Industrial', '793501002029', 'Carpets & Mats', 'Cushioned PVC', 'Metallic Grey', 'meter', true, 2600, 1700, ''),
  P('prd-cpt-030', 'Coin Stud Rubber Floor Runner', 'SafeWalk Rubber', '793501002030', 'Carpets & Mats', 'Heavy Nitrile Rubber', 'Matte Black', 'meter', true, 2950, 1950, ''),
  P('prd-cpt-031', 'Non-Slip Mesh Kitchen Matting', 'GripPro Floor', '793501002031', 'Carpets & Mats', 'PVC Cushion Foam Mesh', 'Terracotta Red', 'meter', true, 1450, 920, ''),
  P('prd-cpt-032', 'Ribbed Entrance Barrier Carpet', 'CleanStep Heavy', '793501002032', 'Carpets & Mats', 'Coarse Polypropylene', 'Dark Brown', 'meter', true, 2200, 1420, ''),
  P('prd-cpt-034', 'Natural Coir Doormatting Roll', 'Ceylon Coir Mill', '793501002034', 'Carpets & Mats', '100% Coconut Coir Rubber', 'Natural Brown', 'meter', true, 3100, 2000, ''),
  P('prd-cpt-035', 'Chevron Wood Grain Vinyl Runner', 'DecoFloor Lanka', '793501002035', 'Carpets & Mats', 'Multi-Layer PVC', 'Rustic Oak', 'meter', true, 2750, 1800, ''),
  P('prd-cpt-036', 'Mosque Geometric Prayer Carpet', 'Medina Weave', '793501002036', 'Carpets & Mats', 'High Density BCF Pile', 'Islamic Green', 'meter', true, 5800, 3900, ''),
  P('prd-cpt-037', 'Luxury Shaggy Fluffy Rug Roll', 'SilkPlush Co', '793501002037', 'Carpets & Mats', 'Microfiber Silk Shag', 'Champagne Beige', 'meter', true, 4900, 3300, ''),
  P('prd-cpt-038', 'Heavy Transparent Carpet Protector', 'ShieldFilm Heavy', '793501002038', 'Carpets & Mats', 'Clear Ribbed Vinyl', 'Clear Transparent', 'meter', true, 1650, 1050, ''),

  // --- Auto & Bike Rexine (9 products) ---
  P('prd-aut-039', 'Perforated Car Seat Leatherette', 'AutoLux Pro', '793501003039', 'Auto & Bike Rexine', 'Perforated Automotive PU', 'Jet Black', 'meter', true, 2900, 1900, ''),
  P('prd-aut-040', 'Perforated Car Seat Leatherette', 'AutoLux Pro', '793501003040', 'Auto & Bike Rexine', 'Perforated Automotive PU', 'Camel Tan', 'meter', true, 2900, 1900, ''),
  P('prd-aut-041', 'Carbon Fiber 3D Textured Vinyl', 'Apex Tuning', '793501003041', 'Auto & Bike Rexine', 'Textured PVC Film', 'Gloss Carbon', 'meter', true, 2600, 1700, ''),
  P('prd-aut-042', 'Heavy Bike Seat Anti-Slip Rexine', 'Bikers Armour', '793501003042', 'Auto & Bike Rexine', 'Grip Embossed Rexine', 'Matte Black', 'meter', true, 1950, 1250, ''),
  P('prd-aut-044', 'Auto Roof Headliner Foam Fabric', 'Kandy Auto Trim', '793501003044', 'Auto & Bike Rexine', 'Foam-Backed Knit', 'Pearl Grey', 'meter', true, 2400, 1550, ''),
  P('prd-aut-046', 'Steering Wheel Leather Wrap Roll', 'Formula Grip', '793501003046', 'Auto & Bike Rexine', 'Reinforced Nappa PU', 'Perforated Black', 'roll', false, 1650, 950, ''),
  P('prd-aut-047', 'Crocodile Grain Automotive Rexine', 'Deen Custom', '793501003047', 'Auto & Bike Rexine', 'Deep Embossed PVC', 'Midnight Black', 'meter', true, 3100, 2050, ''),
  P('prd-aut-050', 'Thermal Heat Barrier Underlay', 'ThermalGuard', '793501003050', 'Auto & Bike Rexine', 'Aluminium Foil Fiberglass', 'Silver', 'meter', true, 1800, 1150, ''),
  P('prd-aut-051', 'Alcantara Style Dashboard Wrap', 'SuedeCraft', '793501003051', 'Auto & Bike Rexine', 'Ultra-Fine Micro-Suede', 'Anthracite Dark', 'meter', true, 4200, 2850, ''),

  // --- Genuine Leathers & Hides (5 products) ---
  P('prd-gen-053', 'Full Grain Buffalo Upholstery Hide', 'Deen Tannery', '793501004053', 'Genuine Leathers', '100% Genuine Buffalo Hide', 'Dark Walnut', 'sq.ft', false, 850, 580, ''),
  P('prd-gen-054', 'Crazy Horse Pull-Up Cowhide', 'Deen Tannery', '793501004054', 'Genuine Leathers', 'Waxed Pull-Up Cowhide', 'Vintage Saddle', 'sq.ft', false, 950, 650, ''),
  P('prd-gen-057', 'Suede Split Cow Leather', 'Kandy Leather', '793501004057', 'Genuine Leathers', 'Split Genuine Suede', 'Camel Brown', 'sq.ft', false, 680, 450, ''),
  P('prd-gen-061', 'Embossed Snake Grain Genuine Leather', 'Exotic Finishes', '793501004061', 'Genuine Leathers', 'Genuine Embossed Cow', 'Python Grey', 'sq.ft', false, 1300, 900, ''),
  P('prd-gen-064', 'Metallic Bronze Calfskin Hide', 'Luxe Metallics', '793501004064', 'Genuine Leathers', 'Foil Finished Calf', 'Metallic Bronze', 'sq.ft', false, 1380, 950, ''),

  // --- Foam & Padding (4 products) ---
  P('prd-fom-065', 'High Density Blue Sofa Foam 1"', 'Sabaragamuwa Foam', '793501005065', 'Foam & Padding', 'Pure Polyurethane D-28', 'Sky Blue', 'sheet', false, 2400, 1600, ''),
  P('prd-fom-070', 'Memory Foam Topper Slab 2"', 'CloudRest Tech', '793501005070', 'Foam & Padding', 'Visco-Elastic Memory Foam', 'Cream Yellow', 'sheet', false, 9500, 6800, ''),
  P('prd-fom-071', 'Dacron Polyester Cushion Wadding', 'FiberFill Pro', '793501005071', 'Foam & Padding', 'Polyester Thermal Batting', 'Pure White', 'meter', true, 420, 250, ''),
  P('prd-fom-073', 'Acoustic Egg-Crate Foam Panel 2"', 'SoundMaster LK', '793501005073', 'Foam & Padding', 'Profiled Acoustic Polyurethane', 'Dark Charcoal', 'sheet', false, 3200, 2100, ''),

  // --- Zippers & Fasteners (4 products) ---
  P('prd-zip-075', 'Zipper Slider Lock #5 Metal (Pkt 100 pcs)', 'YKK Lanka', '793501006075', 'Zippers & Fasteners', 'Die-Cast Zinc Alloy', 'Antique Brass', 'pkt', false, 1850, 1100, '', 100),
  P('prd-zip-076', 'Zipper Slider Lock #5 Nylon (Pkt 100 pcs)', 'YKK Lanka', '793501006076', 'Zippers & Fasteners', 'Nylon Coil Puller', 'Black', 'pkt', false, 1450, 850, '', 100),
  P('prd-zip-078', 'Continuous Nylon Coil Zipper #5 Roll', 'YKK Lanka', '793501006078', 'Zippers & Fasteners', 'Spiral Nylon Coil', 'Jet Black', 'meter', true, 85, 48, ''),
  P('prd-zip-083', 'Heavy Duty Velcro Hook & Loop 2"', 'GripFast Lanka', '793501006083', 'Zippers & Fasteners', 'Woven Polyamide', 'Black', 'meter', true, 190, 110, ''),

  // --- Clips, Hooks & Hardware (11 products) ---
  P('prd-clp-085', 'Helmet Quick-Release Chin Clip (Pkt 10 pcs)', 'RiderPro Safety', '793501007085', 'Clips & Hardware', 'Hardened POM Plastic & Steel', 'Black / Red Button', 'pkt', false, 1250, 750, '', 10),
  P('prd-clp-086', 'Helmet Double-D Ring Buckle Set (Pkt 20 pcs)', 'MotoSpeed Hardware', '793501007086', 'Clips & Hardware', 'Stainless Steel Coated', 'Gunmetal Grey', 'pkt', false, 1650, 1000, '', 20),
  P('prd-clp-087', 'Curtain Steel Wire Pleat Hooks (Pkt 100 pcs)', 'DrapeWell Lanka', '793501007087', 'Clips & Hardware', 'Zinc Plated Steel Wire', 'Silver Chrome', 'pkt', false, 950, 550, '', 100),
  P('prd-clp-089', 'Curtain Header Pleating Tape 3" Roll', 'DrapeWell Lanka', '793501007089', 'Clips & Hardware', 'Heavy Woven Polyester', 'White', 'meter', true, 65, 38, ''),
  P('prd-clp-090', 'Curtain Metal Eyelet Rings 40mm (Pkt 50 pcs)', 'Royal Drape', '793501007090', 'Clips & Hardware', 'Snap-On Brass Finish', 'Antique Copper', 'pkt', false, 2800, 1750, '', 50),
  P('prd-clp-091', 'Sofa Zig-Zag Heavy Spring Wire Roll', 'FlexSteel Springs', '793501007091', 'Clips & Hardware', 'Carbon Spring Steel 9 Gauge', 'Oiled Steel', 'meter', true, 380, 230, '〰️'),
  P('prd-clp-093', 'High Tension Sofa Elastic Webbing 2"', 'TensionMaster', '793501007093', 'Clips & Hardware', 'Rubber & Polypropylene Core', 'Green / Black Stripe', 'meter', true, 140, 82, ''),
  P('prd-clp-094', 'Heavy Jute Sofa Foundation Webbing 3"', 'Natural Jute Mill', '793501007094', 'Clips & Hardware', '100% Heavy Jute Fiber', 'Golden Jute', 'meter', true, 175, 105, ''),
  P('prd-clp-095', 'Brass Press Snap Buttons 15mm (Pkt 50 sets)', 'SnapPro Fasteners', '793501007095', 'Clips & Hardware', 'Solid Brass Anti-Rust', 'Polished Brass', 'pkt', false, 1950, 1200, '', 50),
  P('prd-clp-096', 'Hollow Brass Rivets & Burrs (Pkt 100 pcs)', 'CraftSteel LK', '793501007096', 'Clips & Hardware', 'Brass Tubular Rivets', 'Antique Bronze', 'pkt', false, 1350, 800, '', 100),
  P('prd-clp-098', 'Heavy Side-Release Plastic Buckles 1" (Pkt 25 pcs)', 'ToughBuckle', '793501007098', 'Clips & Hardware', 'Polyacetal Resilient Plastic', 'Black', 'pkt', false, 1450, 900, '', 25),

  // --- Adhesives, Threads & Tools (12 products) ---
  P('prd-adh-099', 'Dunlop Heavy Contact Adhesive 1L Can', 'Dunlop Adhesives', '793501008099', 'Adhesives & Tools', 'Neoprene Contact Cement', 'Amber Yellow', 'can', false, 2450, 1700, ''),
  P('prd-adh-100', 'Bostik Industrial Contact Adhesive 3L Tin', 'Bostik Industrial', '793501008100', 'Adhesives & Tools', 'High Tack Polychloroprene', 'Amber Gel', 'can', false, 6800, 4800, ''),
  P('prd-adh-101', 'Bondtite Fast Foam Spray Adhesive 500ml', 'Bondtite Chemicals', '793501008101', 'Adhesives & Tools', 'Aerosol Spray Bonding Glue', 'Clear Mist', 'can', false, 1850, 1200, ''),
  P('prd-adh-102', 'Bostik Quick Dry Leather Cement 500ml', 'Bostik Industrial', '793501008102', 'Adhesives & Tools', 'Fast Setting Leather Cement', 'Clear Amber', 'can', false, 1550, 1000, ''),
  P('prd-adh-103', 'Bonded Nylon Upholstery Thread V-69 Spool', 'Coats Astra', '793501008103', 'Adhesives & Tools', 'Bonded Nylon Filament 3000m', 'Black', 'spool', false, 1650, 1050, ''),
  P('prd-adh-104', 'Bonded Nylon Upholstery Thread V-69 Spool', 'Coats Astra', '793501008104', 'Adhesives & Tools', 'Bonded Nylon Filament 3000m', 'Light Beige', 'spool', false, 1650, 1050, ''),
  P('prd-adh-105', 'Waxed Polyester Hand Stitching Thread 150m', 'CraftWax Threads', '793501008105', 'Adhesives & Tools', 'Braided Waxed Cord 0.8mm', 'Dark Brown', 'spool', false, 950, 580, ''),
  P('prd-adh-106', 'Heavy Rotary Leather Hole Punch Tool', 'ProPunch Germany', '793501008106', 'Adhesives & Tools', 'Drop Forged Steel 6-Hole', 'Chrome / Red Grip', 'pcs', false, 3200, 2100, ''),
  P('prd-adh-107', 'Leather Skiving Safety Knife with 10 Blades', 'Olfa Craft', '793501008107', 'Adhesives & Tools', 'Skiving Japanese Steel', 'Steel Yellow', 'pcs', false, 2850, 1850, ''),
  P('prd-adh-108', 'Heavy Duty 10" Tailor Upholstery Shears', 'Mundial Heavy', '793501008108', 'Adhesives & Tools', 'Carbon Steel Razor Edge', 'Black Handle', 'pcs', false, 4800, 3200, ''),
  P('prd-adh-109', 'Galvanized Upholstery Staples 71/10 (Box 10k)', 'Prebena Lanka', '793501008109', 'Adhesives & Tools', 'Galvanized Fine Wire 10mm', 'Silver', 'pkt', false, 1950, 1250, '', 10000),
  P('prd-adh-110', 'Double-Faced Nylon & Rubber Mallet', 'ToughStrike Tools', '793501008110', 'Adhesives & Tools', 'Non-Marring Dual Head', 'Orange / Black', 'pcs', false, 2200, 1400, ''),
];

export const invoiceDate = (d: Date) => {
  const y = String(d.getFullYear()).slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
};

/** What a new shop starts with: the product list and settings, with no stock counted and nothing sold yet. */
export const createSeed = (): StoreData => {
  const settings: Settings = {
    businessName: 'Leather House',
    tagline: 'Premium Leather, Upholstery & Carpet Specialists',
    receiptFooter: 'Thank you for shopping with us! We cut to any measurement.',
    paperWidth: '80mm',
    autoPrint: false,
    tillOutletId: 'store-kcc',
    maxCashierDiscount: 20,
    lowStockLevel: 15,
    pointsPer100: 1,
    conversions: DEFAULT_CONVERSION_SETTINGS,
    hideProductNamesOnBill: false,
    superOwnerPin: '9999',
    taxReportingPercentage: 50,
    tinNumber: '102849501-7000',
    vatNumber: '102849501-7000-V',
  };

  return {
    version: STORE_VERSION,
    outlets: OUTLETS,
    products: PRODUCTS,
    customers: [],
    suppliers: [],
    supplierBills: [],
    purchaseOrders: [],
    goodsReceipts: [],
    orders: [],
    shifts: [],
    expenses: [],
    settings,
  };
};
