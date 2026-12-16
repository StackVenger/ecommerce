import { toast } from 'sonner';

/**
 * Shown when a shopper presses Add to Cart for something already in the
 * cart. One toast at a time (fixed id), with a shortcut to the cart.
 */
export function notifyAlreadyInCart(name?: string) {
  toast.info(name ? `${name} is already in your cart` : 'This item is already in your cart', {
    id: 'already-in-cart',
    action: { label: 'View cart', onClick: () => window.location.assign('/cart') },
  });
}
