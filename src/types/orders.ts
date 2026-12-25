export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "completed";

export type OrderPaymentStatus =
  | "unpaid"
  | "pending"
  | "paid"
  | "failed"
  | "partially_refunded"
  | "refunded";

export type OrderWhatsAppConfirmationStatus =
  | "pending"
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "confirmed"
  | "rejected";

export type OrderWhatsAppFlowStatus =
  | "not_started"
  | "sent"
  | "opened"
  | "submitted"
  | "confirmed"
  | "rejected"
  | "failed";

export interface TrxOrderItem {
  name?: string;
  title?: string;
  product_name?: string;
  product_image?: string | null;
  sku?: string;
  quantity?: number;
  qty?: number;
  price?: number | string;
  unit_price?: number | string;
  subtotal?: number | string;
  [key: string]: unknown;
}

export interface TrxOrder {
  id: string;
  order_number: string;
  status: OrderStatus;
  payment_status: OrderPaymentStatus;
  payment_method: string | null;
  shipping_method: string;
  subtotal: number | string;
  shipping_cost: number | string;
  discount_amount: number | string;
  total_amount: number | string;
  customer_name: string;
  customer_phone: string;
  shipping_name: string;
  shipping_phone: string;
  shipping_address: string;
  notes: string | null;
  items: TrxOrderItem[];
  whatsapp_confirmation_status: OrderWhatsAppConfirmationStatus;
  whatsapp_confirmation_wamid: string | null;
  whatsapp_flow_status: OrderWhatsAppFlowStatus;
  whatsapp_last_error: string | null;
  whatsapp_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}
