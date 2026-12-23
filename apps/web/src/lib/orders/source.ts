/** Where an order came from. WEBSITE is set by the checkout, the rest by staff. */
export const ORDER_SOURCES = {
  WEBSITE: 'Website',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  WHATSAPP: 'WhatsApp',
  TIKTOK: 'TikTok',
  TWITTER: 'Twitter (X)',
  YOUTUBE: 'YouTube',
  PHONE: 'Phone call',
  DIRECT: 'Direct',
  OTHER: 'Other',
} as const;

export type OrderSource = keyof typeof ORDER_SOURCES;

/** The sources staff can choose for an order they enter. */
export const MANUAL_SOURCES = (Object.keys(ORDER_SOURCES) as OrderSource[]).filter(
  (s) => s !== 'WEBSITE',
);
