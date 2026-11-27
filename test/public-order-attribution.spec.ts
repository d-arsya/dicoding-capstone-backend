import { describe, expect, it, vi } from 'vitest';
import { createOrderSchema } from '../src/orders/order.schemas.js';
import { PublicOrderService } from '../src/orders/public-order.service.js';

const table = { id: 'table-a', tenantId: 'tenant-a', qrToken: 'qr' };

function service(attributableSessionId: ReturnType<typeof vi.fn>) {
  // Hanya ChatSessionService yang dipakai helper atribusi; dependensi lain tidak disentuh.
  const unused = undefined as never;
  const instance = new PublicOrderService(
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    { attributableSessionId } as never,
    unused,
  );
  return instance as unknown as {
    chatSessionId: (
      token: string | undefined,
      target: typeof table,
    ) => Promise<string | null>;
    hashRequest: (input: unknown) => string;
  };
}

const order = {
  customerPhone: '081234567890',
  paymentMethod: 'cash' as const,
  items: [
    {
      menuItemId: '123e4567-e89b-42d3-a456-426614174000',
      quantity: 1,
      optionChoiceIds: [],
    },
  ],
};

describe('public order chat attribution', () => {
  it('stores the session from a valid token', async () => {
    const lookup = vi.fn().mockResolvedValue('session-1');

    await expect(service(lookup).chatSessionId('token', table)).resolves.toBe(
      'session-1',
    );
    expect(lookup).toHaveBeenCalledWith('token', table);
  });

  it('never fails the order when the token is missing, invalid, or errors', async () => {
    const missing = vi.fn();
    const invalid = vi.fn().mockResolvedValue(null);
    const broken = vi.fn().mockRejectedValue(new Error('boom'));

    await expect(
      service(missing).chatSessionId(undefined, table),
    ).resolves.toBeNull();
    expect(missing).not.toHaveBeenCalled();
    await expect(
      service(invalid).chatSessionId('token', table),
    ).resolves.toBeNull();
    await expect(
      service(broken).chatSessionId('token', table),
    ).resolves.toBeNull();
  });

  it('keeps the idempotency hash stable when the chat token changes', () => {
    const subject = service(vi.fn());
    const plain = createOrderSchema.parse(order);
    const first = createOrderSchema.parse({ ...order, chatSessionToken: 'a' });
    const renewed = createOrderSchema.parse({
      ...order,
      chatSessionToken: 'b',
    });

    expect(first.chatSessionToken).toBe('a');
    expect(subject.hashRequest(first)).toBe(subject.hashRequest(plain));
    expect(subject.hashRequest(renewed)).toBe(subject.hashRequest(plain));
  });
});
