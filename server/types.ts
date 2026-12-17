export interface UserRow {
  id: number;
  name: string;
  phone: string;
  password_hash: string;
  created_at: string;
}

export interface ShopRow {
  id: number;
  user_id: number;
  name: string;
  owner_name: string;
  business_type: string;
  city: string;
  address: string;
  phone: string;
  language: string;
  reminder_language: string;
  currency: string;
  text_size: string;
  memory_enabled: number;
  onboarding_complete: number;
  is_demo: number;
  created_at: string;
}

export interface CustomerRow {
  id: number;
  shop_id: number;
  name: string;
  phone: string | null;
  address: string | null;
  language: string;
  notes: string | null;
  created_at: string;
}

export interface ProductRow {
  id: number;
  shop_id: number;
  name: string;
  aliases: string;
  unit: string;
  price_paise: number;
  active: number;
  created_at: string;
}

export interface OrderRow {
  id: number;
  shop_id: number;
  customer_id: number;
  order_no: string;
  status: 'draft' | 'confirmed' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled';
  source_message: string | null;
  order_date: string;
  due_date: string | null;
  delivery_date: string | null;
  delivery_slot: string | null;
  notes: string | null;
  total_paise: number;
  created_at: string;
  updated_at: string;
}

export interface OrderItemRow {
  id: number;
  order_id: number;
  product_id: number | null;
  name: string;
  qty: number;
  unit: string;
  price_paise: number;
  total_paise: number;
}

export interface PaymentRow {
  id: number;
  shop_id: number;
  customer_id: number;
  order_id: number | null;
  amount_paise: number;
  method: 'cash' | 'upi' | 'bank_transfer' | 'other';
  paid_at: string;
  note: string | null;
  created_at: string;
}

export interface LedgerRow {
  id: number;
  shop_id: number;
  customer_id: number;
  order_id: number | null;
  payment_id: number | null;
  type: 'charge' | 'payment' | 'adjustment';
  amount_paise: number;
  description: string;
  entry_date: string;
  created_at: string;
}

export interface CommitmentRow {
  id: number;
  shop_id: number;
  customer_id: number;
  order_id: number | null;
  type: 'delivery' | 'payment_followup' | 'delivery_change' | 'other';
  status: 'open' | 'done' | 'cancelled';
  due_date: string | null;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: number;
  shop_id: number;
  customer_id: number;
  body: string;
  received_at: string;
  status: 'new' | 'processed';
  order_id: number | null;
  created_at: string;
}

export interface ReminderRow {
  id: number;
  shop_id: number;
  customer_id: number;
  order_id: number | null;
  language: string;
  body: string;
  status: 'draft' | 'sent_demo';
  created_at: string;
  updated_at: string;
}

export interface OutboxRow {
  id: number;
  shop_id: number;
  customer_id: number;
  event_type: string;
  external_id: string;
  payload: string;
  status: 'pending' | 'synced' | 'failed' | 'skipped';
  memory_id: number | null;
  source_id: string | null;
  attempts: number;
  last_error: string | null;
  request_id: string | null;
  created_at: string;
  updated_at: string;
}
