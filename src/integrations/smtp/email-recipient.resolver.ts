import { Injectable } from '@nestjs/common';
import type { SendMailOptions } from 'nodemailer';

export type EmailMessage = Omit<SendMailOptions, 'from'> & {
  from?: SendMailOptions['from'];
};

@Injectable()
export class EmailRecipientResolver {
  resolve(message: EmailMessage, dumpEmail?: string): EmailMessage {
    if (!dumpEmail) return message;

    return {
      ...message,
      to: dumpEmail,
      cc: undefined,
      bcc: undefined,
    };
  }
}
