/**
 * The home page's sections, as the admin arranges them in
 * Admin → Content → Home page layout (stored as GENERAL.home_sections JSON).
 * Both the admin page and the storefront read them through
 * parseHomeSections, so a missing, old or broken setting always falls back
 * to the default layout.
 */
export type HomeSectionType =
  | 'hero'
  | 'promo_boxes'
  | 'categories'
  | 'featured'
  | 'new_arrivals'
  | 'client_reviews';

export interface HomeSection {
  type: HomeSectionType;
  visible: boolean;
  /** Section heading on the store; only for sections that have one. */
  heading?: string;
}

export const HOME_SECTION_INFO: Record<
  HomeSectionType,
  { label: string; description: string; defaultHeading?: string }
> = {
  hero: {
    label: 'Hero banner',
    description: 'Rotating banners at the top (Admin → Banners, Hero position).',
  },
  promo_boxes: {
    label: 'Promo boxes',
    description: 'Deals, Shop by Brand and the Sidebar banners as a compact grid.',
  },
  categories: {
    label: 'Shop by Categories',
    description: 'Top-level categories with photos and product counts.',
    defaultHeading: 'Shop by Categories',
  },
  featured: {
    label: 'Featured Products',
    description: 'Products marked as featured, most viewed first.',
    defaultHeading: 'Featured Products',
  },
  new_arrivals: {
    label: 'New Arrivals',
    description: 'The newest products.',
    defaultHeading: 'New Arrivals',
  },
  client_reviews: {
    label: 'Client Reviews',
    description: 'Photos of customer reviews as a sliding row (Admin → Content → Client reviews).',
    defaultHeading: 'Client Reviews',
  },
};

export const DEFAULT_HOME_SECTIONS: HomeSection[] = [
  { type: 'hero', visible: true },
  { type: 'promo_boxes', visible: true },
  { type: 'categories', visible: true },
  { type: 'featured', visible: true },
  { type: 'new_arrivals', visible: true },
  { type: 'client_reviews', visible: true },
];

const HEADING_MAX = 80;

/**
 * Read the saved layout: known sections in their saved order (each once),
 * then any section the saved list doesn't mention, in default order, so new
 * sections still appear. Headings are trimmed; an empty heading means the
 * default one.
 */
export function parseHomeSections(raw: unknown): HomeSection[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  // The earlier Home layout page saved a different shape ({ id, sortOrder,
  // props, ... } with other section types); it was never shown on the store,
  // so treat it as "not set".
  const oldFormat =
    Array.isArray(list) &&
    (list as Array<Record<string, unknown>>).some(
      (item) => item && typeof item === 'object' && ('sortOrder' in item || 'props' in item),
    );
  if (!Array.isArray(list) || oldFormat) {
    return DEFAULT_HOME_SECTIONS.map((s) => ({ ...s }));
  }
  const seen = new Set<HomeSectionType>();
  const out: HomeSection[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const type = item?.type as HomeSectionType;
    if (!type || !(type in HOME_SECTION_INFO) || seen.has(type)) {
      continue;
    }
    seen.add(type);
    const heading =
      typeof item.heading === 'string' ? item.heading.trim().slice(0, HEADING_MAX) : '';
    out.push({
      type,
      visible: item.visible !== false,
      ...(HOME_SECTION_INFO[type].defaultHeading && heading ? { heading } : {}),
    });
  }
  for (const def of DEFAULT_HOME_SECTIONS) {
    if (!seen.has(def.type)) {
      out.push({ ...def });
    }
  }
  return out;
}

/** The heading to show: the admin's own, or the default. */
export function sectionHeading(section: HomeSection): string {
  return section.heading?.trim() || HOME_SECTION_INFO[section.type].defaultHeading || '';
}
