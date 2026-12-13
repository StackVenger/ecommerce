/**
 * The link a customer gets in order emails. Registered customers go to the
 * order in their account (the page is addressed by order number, not the
 * internal id); guests go to the public tracker with the order number and
 * their email filled in, which is what the tracker needs to show the order.
 */
export function customerOrderUrl(
  publicUrl: string,
  order: { orderNumber: string; registered: boolean; email?: string | null },
): string {
  const base = publicUrl.replace(/\/+$/, '');
  if (order.registered) {
    return `${base}/account/orders/${encodeURIComponent(order.orderNumber)}`;
  }
  const params = new URLSearchParams({ orderNumber: order.orderNumber });
  if (order.email) {
    params.set('email', order.email);
  }
  return `${base}/orders/track?${params.toString()}`;
}
