/** @type {import('next').NextConfig} */
/**
 * Content Security Policy: our own scripts plus the services the storefront
 * really uses (Google sign-in/Firebase, analytics and pixel when configured,
 * Google Fonts, images from any HTTPS source such as Cloudinary). Next.js
 * hydration needs inline scripts.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://accounts.google.com https://apis.google.com https://www.gstatic.com https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://www.facebook.com https://challenges.cloudflare.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests',
].join('; ');

const nextConfig = {
  output: 'standalone',

  // Do not advertise the framework in every response.
  poweredByHeader: false,

  eslint: {
    ignoreDuringBuilds: true,
  },

  typescript: {
    ignoreBuildErrors: true,
  },

  transpilePackages: ['@ecommerce/ui', '@ecommerce/types'],

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'avatars.githubusercontent.com',
        pathname: '/**',
      },
    ],
    formats: ['image/avif', 'image/webp'],
  },

  experimental: {
    optimizePackageImports: ['lucide-react', '@ecommerce/ui'],
  },

  /** Short or common addresses for the info pages and order tracking. */
  async redirects() {
    return [
      ['/about', '/about-us'],
      ['/contact', '/contact-us'],
      ['/privacy', '/privacy-policy'],
      ['/terms', '/terms-conditions'],
      ['/returns', '/refund-policy'],
      ['/return-policy', '/refund-policy'],
      ['/track-order', '/orders/track'],
      ['/track', '/orders/track'],
      // Common guesses for the account pages and the FAQ.
      ['/wishlist', '/account/wishlist'],
      ['/orders', '/account/orders'],
      ['/faqs', '/faq'],
      // One product listing: /shop was a second copy of /products. The query
      // (?brand=, ?category=, …) is kept, and /products understands it.
      ['/shop', '/products'],
    ].map(([source, destination]) => ({ source, destination, permanent: true }));
  },

  /** Headers for security */
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          // Production only: the dev server needs eval for fast refresh.
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY }]
            : []),
        ],
      },
    ];
  },
};

module.exports = nextConfig;
