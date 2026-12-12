export const ORDER_STATUSES = ['pending', 'paid', 'payment_failed', 'expired', 'fulfilled', 'shipped', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Awaiting payment',
  paid: 'Paid, to pack',
  payment_failed: 'Payment failed',
  expired: 'Checkout expired',
  fulfilled: 'Packed / ready',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};
/** Statuses an admin can move an order to by hand. Payment states come from Stripe. */
export const ADMIN_SETTABLE: OrderStatus[] = ['paid', 'fulfilled', 'shipped', 'cancelled', 'refunded'];
