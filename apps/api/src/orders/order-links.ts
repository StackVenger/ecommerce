/**
 * The link a customer gets in order emails. Registered customers go to the
 * order in their account (the page is addressed by order number, not the
 * internal id); guests go to the public tracker with the order number
 * filled in and confirm with their phone or email there. Contact details
 * are kept out of the URL (it ends up in logs and browser history, and with
 * the order number it would open the order).
 */
export function customerOrderUrl(
  publicUrl: string,
  order: { orderNumber: string; registered: boolean; email?: string | null },
): string {
  const base = publicUrl.replace(/\/+$/, '');
  if (order.registered) {
    return `${base}/account/orders/${encodeURIComponent(order.orderNumber)}`;
  }
  return `${base}/orders/track?orderNumber=${encodeURIComponent(order.orderNumber)}`;
}
