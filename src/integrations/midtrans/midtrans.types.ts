export interface MidtransCredentials {
  serverKey: string;
  clientKey?: string | null | undefined;
  isProduction?: boolean | undefined;
}

export interface MidtransCredentialOverride {
  serverKey?: string | undefined;
  clientKey?: string | null | undefined;
  isProduction?: boolean | undefined;
}

export interface MidtransItemDetail {
  id: string;
  price: number;
  quantity: number;
  name: string;
}

export interface MidtransCustomerDetails {
  firstName?: string | null;
  phone?: string | null;
}

export interface MidtransChargeQrisParams {
  orderId: string;
  grossAmount: number;
  items?: MidtransItemDetail[];
  customer?: MidtransCustomerDetails;
  customField1?: string | null | undefined;
}

export interface MidtransAction {
  name: string;
  method: string;
  url: string;
}

export interface MidtransChargeResponse {
  statusCode: string;
  statusMessage: string;
  transactionId: string;
  orderId: string;
  grossAmount: string;
  currency: string;
  paymentType: string;
  transactionTime: string;
  transactionStatus: string;
  fraudStatus?: string | undefined;
  actions?: MidtransAction[] | undefined;
  qrString?: string | undefined;
}

export interface MidtransNotificationPayload {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
  transaction_status: string;
  transaction_id: string;
  payment_type?: string;
  fraud_status?: string;
  settlement_time?: string;
  custom_field1?: string;
}

/**
 * Response from GET /v2/{order_id}/status.
 * Used to verify webhook authenticity per Midtrans best practice.
 */
export interface MidtransStatusResponse {
  statusCode: string;
  statusMessage: string;
  transactionId: string;
  orderId: string;
  grossAmount: string;
  currency: string;
  paymentType: string;
  transactionTime: string;
  transactionStatus: string;
  fraudStatus?: string | undefined;
  settlementTime?: string | undefined;
  signatureKey?: string | undefined;
}
