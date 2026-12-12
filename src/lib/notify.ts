// TEMPORARY STAND-IN. The email/CRM thread owns the real src/lib/notify.ts
// (Resend confirmation emails + Mirola sale push). Take that version on merge.
export interface OrderData {
  orderNumber: string;
  paymentRef: string;
  customer: { name: string; email: string; phone?: string };
  items: { title: string; variant: string; quantity: number; unitPrice: number }[];
  subtotal: number;
  shipping: number;
  total: number;
  currency?: string;
  shippingMethod?: string;
  shippingAddress?: { name: string; line1: string; line2?: string; city: string; county?: string; postcode: string; country: string };
  createdAt?: string;
}

/** Never throws. */
export async function handleOrderPaid(_order: OrderData): Promise<void> {}
