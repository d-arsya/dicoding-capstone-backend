import { Injectable } from '@nestjs/common';

export interface EmailRecipient {
  email: string;
  name?: string;
}

export interface EmailMessage {
  to: EmailRecipient[];
  cc?: EmailRecipient[];
  bcc?: EmailRecipient[];
  subject?: string;
  htmlContent?: string;
  textContent?: string;
  templateId?: number;
  params?: Record<string, unknown>;
  replyTo?: EmailRecipient;
  tags?: string[];
  headers?: Record<string, unknown>;
  attachment?: Array<{ name?: string; content?: string; url?: string }>;
}

@Injectable()
export class EmailRecipientResolver {
  resolve(message: EmailMessage, dumpEmail?: string): EmailMessage {
    if (!dumpEmail) return message;

    return {
      ...message,
      to: [{ email: dumpEmail }],
      cc: undefined,
      bcc: undefined,
    };
  }
}
