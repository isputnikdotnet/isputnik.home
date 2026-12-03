import {
  BookOpen, Search, Rocket, Heart, Landmark, Briefcase, FlaskConical, Baby, LayoutGrid,
  Ghost, Sword, Globe, Star, Sparkles, Music, Mic, GraduationCap, Map, Skull, Drama, Laugh,
  Compass, Castle, Bird, Radio, Archive, Library, Podcast, Fingerprint, Church,
  Folder, IdCard, PiggyBank, Wallet, CreditCard, Receipt, Shield, Stethoscope, HeartPulse, House, Car,
  Plane, Scale, FileText, Zap, Phone, Wrench, PawPrint, Building2, type LucideIcon
} from "lucide-react";

// Curated set the admin can pick from. Keys are stored in categories.icon (kebab-case
// to match lucide names); values are the components from the already-bundled icon set.
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "book-open": BookOpen,
  "search": Search,
  "rocket": Rocket,
  "heart": Heart,
  "landmark": Landmark,
  "briefcase": Briefcase,
  "flask-conical": FlaskConical,
  "baby": Baby,
  "layout-grid": LayoutGrid,
  "ghost": Ghost,
  "sword": Sword,
  "globe": Globe,
  "star": Star,
  "sparkles": Sparkles,
  "music": Music,
  "mic": Mic,
  "laugh": Laugh,
  "graduation-cap": GraduationCap,
  "map": Map,
  "skull": Skull,
  "drama": Drama,
  "compass": Compass,
  "castle": Castle,
  "bird": Bird,
  "radio": Radio,
  "archive": Archive,
  "library": Library,
  "podcast": Podcast,
  "fingerprint": Fingerprint,
  "church": Church,
  // Kinds of paper (document categories), offered by DOCUMENT_CATEGORY_ICONS.
  "folder": Folder,
  "id-card": IdCard,
  "piggy-bank": PiggyBank,
  "wallet": Wallet,
  "credit-card": CreditCard,
  "receipt": Receipt,
  "shield": Shield,
  "stethoscope": Stethoscope,
  "heart-pulse": HeartPulse,
  "house": House,
  "car": Car,
  "plane": Plane,
  "scale": Scale,
  "file-text": FileText,
  "zap": Zap,
  "phone": Phone,
  "wrench": Wrench,
  "paw-print": PawPrint,
  "building": Building2
};

/** The icons a document category may wear, in the order the picker offers them;
 *  each has a name under common:documents.icons. The server seeds the starters'
 *  (document/categories.ts, STARTER_ICONS). */
export const DOCUMENT_CATEGORY_ICONS = [
  "folder", "file-text", "id-card", "landmark", "piggy-bank", "wallet", "credit-card", "receipt",
  "shield", "stethoscope", "heart-pulse", "house", "building", "zap", "phone", "wrench", "car",
  "plane", "briefcase", "graduation-cap", "scale", "baby", "paw-print", "archive"
] as const;
export type DocumentCategoryIconKey = (typeof DOCUMENT_CATEGORY_ICONS)[number];

/** A document category's icon: its own, or a folder. */
export function DocumentCategoryIcon({ icon, size = 16 }: { icon: string | null | undefined; size?: number }) {
  return <CategoryIcon icon={icon && CATEGORY_ICONS[icon] ? icon : "folder"} size={size} />;
}

export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICONS);

export function CategoryIcon({ icon, size = 18 }: { icon: string | null; size?: number }) {
  const Icon = (icon && CATEGORY_ICONS[icon]) || LayoutGrid;
  return <Icon size={size} aria-hidden="true" />;
}

// Deterministic accent tint (1..6) for a category's browse tile, derived from its
// stable key so the colour never shifts between renders and any newly-added category
// gets one for free. Maps to the .category-tint-N classes in library-collections.css,
// which build the fill from the theme's own accent vars (works across every theme).
const CATEGORY_TINT_COUNT = 6;
export function categoryTint(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) >>> 0;
  return (hash % CATEGORY_TINT_COUNT) + 1;
}
