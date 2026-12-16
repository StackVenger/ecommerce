import { Facebook, Instagram, Mail, Youtube } from 'lucide-react';

import { cn } from '@/lib/utils';
import { whatsappUrl } from '@/lib/whatsapp';

/** Social profile settings from Admin → Settings → Social media (all optional). */
export interface SocialSettings {
  facebook_url?: string;
  instagram_url?: string;
  youtube_url?: string;
  twitter_url?: string;
  tiktok_url?: string;
  whatsapp_number?: string;
  /** Contact email (Gmail); opens the shopper's mail app. */
  email?: string;
}

type IconComponent = (props: { className?: string }) => JSX.Element;

/* Brand marks lucide does not ship (paths from Simple Icons, CC0). */
const XIcon: IconComponent = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
  </svg>
);

const TikTokIcon: IconComponent = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
  </svg>
);

const WhatsAppIcon: IconComponent = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

function FacebookIcon({ className }: { className?: string }) {
  return <Facebook className={className} strokeWidth={1.75} aria-hidden />;
}
function InstagramIcon({ className }: { className?: string }) {
  return <Instagram className={className} strokeWidth={1.75} aria-hidden />;
}
function YoutubeIcon({ className }: { className?: string }) {
  return <Youtube className={className} strokeWidth={1.75} aria-hidden />;
}
function MailIcon({ className }: { className?: string }) {
  return <Mail className={className} strokeWidth={1.75} aria-hidden />;
}

/** Only http(s) profile URLs are rendered, so a stored `javascript:` URL can't become a link. */
function safeUrl(url?: string): string | null {
  if (!url) {
    return null;
  }
  try {
    const { protocol } = new URL(url.trim());
    return protocol === 'https:' || protocol === 'http:' ? url.trim() : null;
  } catch {
    return null;
  }
}

/** `mailto:` link for a plain email address, or null. */
function mailtoUrl(email?: string): string | null {
  const value = email?.trim();
  return value && /^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(value)
    ? `mailto:${value}`
    : null;
}

export interface SocialLink {
  label: string;
  href: string;
  icon: IconComponent;
  /** Opens in a new tab (web profiles and WhatsApp, not email). */
  external: boolean;
}

/** Resolve the admin social settings into the links that are actually configured. */
export function socialLinksFrom(social?: SocialSettings): SocialLink[] {
  const links: SocialLink[] = [];
  const add = (label: string, href: string | null, icon: IconComponent, external = true) => {
    if (href) {
      links.push({ label, href, icon, external });
    }
  };
  add('Facebook', safeUrl(social?.facebook_url), FacebookIcon);
  add('X (Twitter)', safeUrl(social?.twitter_url), XIcon);
  add('TikTok', safeUrl(social?.tiktok_url), TikTokIcon);
  add('YouTube', safeUrl(social?.youtube_url), YoutubeIcon);
  add('Instagram', safeUrl(social?.instagram_url), InstagramIcon);
  add('WhatsApp', whatsappUrl(social?.whatsapp_number), WhatsAppIcon);
  add('Email', mailtoUrl(social?.email), MailIcon, false);
  return links;
}

interface SocialLinksProps {
  social?: SocialSettings;
  /**
   * `onBrand`: bare white glyphs for a coloured bar.
   * `round`: filled circles for a light footer.
   * `roundDark`: filled circles for a dark footer.
   * `default`: bare grey glyphs.
   */
  variant?: 'default' | 'onBrand' | 'round' | 'roundDark';
  /** Optional leading caption ("Follow Us:"). */
  label?: string;
  className?: string;
}

/** Row of the admin-configured social links; renders nothing when none are set. */
export function SocialLinks({ social, variant = 'default', label, className }: SocialLinksProps) {
  const links = socialLinksFrom(social);
  if (links.length === 0) {
    return null;
  }
  const round = variant === 'round' || variant === 'roundDark';

  return (
    <div className={cn('flex items-center gap-3', className)}>
      {label && (
        <span
          className={cn(
            'text-[13px] font-light',
            variant === 'onBrand' || variant === 'roundDark' ? 'text-white/80' : 'text-gray-500',
          )}
        >
          {label}
        </span>
      )}
      <ul className={cn('flex flex-wrap items-center', round ? 'gap-2.5' : 'gap-3.5')}>
        {links.map(({ label: name, href, icon: Icon, external }) => (
          <li key={name}>
            <a
              href={href}
              {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              aria-label={name}
              title={name}
              className={cn(
                'flex items-center justify-center transition-colors',
                variant === 'onBrand' && 'text-white hover:text-white/70',
                variant === 'default' && 'text-gray-500 hover:text-primary',
                variant === 'round' &&
                  'h-9 w-9 rounded-full bg-gray-100 text-gray-700 hover:bg-primary hover:text-white',
                variant === 'roundDark' &&
                  'h-10 w-10 rounded-full border border-white/10 bg-white/5 text-white/80 hover:border-primary hover:bg-primary hover:text-white',
              )}
            >
              <Icon className={round ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
