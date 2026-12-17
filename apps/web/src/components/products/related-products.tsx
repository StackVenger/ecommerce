'use client';

import type { CardProduct } from '@/lib/related-products';

import { ProductCard } from '@/components/products/product-card';
import { ShopSectionHeading } from '@/components/ui/bento';
import { ScrollRail } from '@/components/ui/scroll-rail';
import { useCart } from '@/hooks/use-cart';
import { useWishlist } from '@/hooks/use-wishlist';

const formatBDT = (n: number) => `৳${n.toLocaleString('en-IN')}`;

/** "You Might Also Like" at the bottom of the product page. */
export function RelatedProducts({ products }: { products: CardProduct[] }) {
  const { cart, addItem, isUpdating } = useCart();
  const { wishlist, toggleWishlist } = useWishlist();
  if (products.length === 0) {
    return null;
  }
  return (
    <section className="mt-12 border-t border-gray-200 pt-10" aria-label="You might also like">
      <ShopSectionHeading title="You Might Also Like" />
      <ScrollRail label="You might also like" itemClassName="w-[46%] sm:w-[31%] lg:w-[23.5%]">
        {products.map((product) => {
          const discount = product.compareAtPrice
            ? Math.round((1 - product.price / product.compareAtPrice) * 100)
            : 0;
          return (
            <ProductCard
              key={product.id}
              href={`/products/${product.slug}`}
              name={product.name}
              image={product.image}
              hoverImage={product.hoverImage}
              brand={product.brand}
              rating={product.reviewCount > 0 ? product.rating : null}
              reviewCount={product.reviewCount}
              price={product.price}
              originalPrice={product.compareAtPrice}
              formatPrice={formatBDT}
              badges={discount > 0 ? [{ label: `-${discount}%`, tone: 'sale' }] : []}
              inCart={cart?.items?.some((item) => item.productId === product.id)}
              outOfStock={product.stock <= 0}
              onAddToCart={() =>
                addItem(
                  { productId: product.id, variantId: product.defaultVariantId, quantity: 1 },
                  { openDrawer: false },
                )
              }
              addDisabled={isUpdating}
              wishlisted={wishlist.has(product.id)}
              onToggleWishlist={() => toggleWishlist(product.id)}
            />
          );
        })}
      </ScrollRail>
    </section>
  );
}
