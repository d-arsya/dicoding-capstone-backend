import { generateKeyPairSync, randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatSessionService,
  qrTokenVersion,
} from '../src/chatbot/chat-session.service.js';
import { ChatbotServiceGuard } from '../src/chatbot/chatbot-service.guard.js';
import { TenantStatus } from '../src/restaurant/entities/restaurant-config.entity.js';
import { RestaurantTableEntity } from '../src/tables/entities/restaurant-table.entity.js';

const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TABLE_A = 'a1a1a1a1-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TABLE_B = 'b1b1b1b1-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const QR_A = 'qr-token-a'.padEnd(48, 'a');
const QR_B = 'qr-token-b'.padEnd(48, 'b');
const SERVICE_TOKEN = 'chatbot-service-token-0123456789abcdef';

function keyPair() {
  return generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
}

const keys = keyPair();
const otherKeys = keyPair();

const tables = [
  {
    id: TABLE_A,
    tenantId: TENANT_A,
    qrToken: QR_A,
    code: 'M01',
    name: 'Meja 01',
    isActive: true,
  },
  {
    id: TABLE_B,
    tenantId: TENANT_B,
    qrToken: QR_B,
    code: 'M01',
    name: 'Meja 01',
    isActive: true,
  },
];

function tenant(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Tenant ${id.slice(0, 1)}`,
    status: TenantStatus.ACTIVE,
    chatbotEnabled: true,
    ...overrides,
  };
}

function matches(row: Record<string, unknown>, where: Record<string, unknown>) {
  return Object.entries(where).every(([key, value]) => row[key] === value);
}

function createService(
  options: {
    tenants?: Record<string, ReturnType<typeof tenant>>;
    configured?: boolean;
    tableRows?: typeof tables;
  } = {},
) {
  const tenants = options.tenants ?? {
    [TENANT_A]: tenant(TENANT_A),
    [TENANT_B]: tenant(TENANT_B),
  };
  const tableRows = options.tableRows ?? tables;
  const tableFindOne = vi.fn(({ where }: { where: Record<string, unknown> }) =>
    Promise.resolve(tableRows.find((row) => matches(row, where)) ?? null),
  );
  const dataSource = {
    getRepository: (entity: unknown) =>
      entity === RestaurantTableEntity
        ? { findOne: tableFindOne }
        : {
            findOneBy: ({ id }: { id: string }) =>
              Promise.resolve(tenants[id] ?? null),
          },
  };
  const configured = options.configured ?? true;
  const values: Record<string, unknown> = {
    CHAT_SESSION_PRIVATE_KEY: configured ? keys.privateKey : undefined,
    CHAT_SESSION_PUBLIC_KEY: configured ? keys.publicKey : undefined,
    CHAT_SESSION_TTL_SECONDS: 7200,
    CHATBOT_SERVICE_TOKEN: configured ? SERVICE_TOKEN : undefined,
    CHATBOT_URL: configured ? 'https://chat.tumbass.my.id' : undefined,
  };
  const config = { get: (key: string) => values[key] };
  const restaurantService = {
    getConfigEntity: vi.fn((id: string) => {
      const found = tenants[id];
      if (!found || found.status !== TenantStatus.ACTIVE)
        return Promise.reject(
          new ForbiddenException({ code: 'TENANT_INACTIVE' }),
        );
      return Promise.resolve(found);
    }),
  };
  const jwt = new JwtService({});
  const service = new ChatSessionService(
    dataSource as never,
    jwt,
    config as never,
    restaurantService as never,
  );
  return { service, jwt, config, tableFindOne };
}

function errorCode(error: unknown) {
  return (error as { getResponse: () => { code: string } }).getResponse().code;
}

async function expectCode(
  promise: Promise<unknown>,
  type: unknown,
  code: string,
) {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(type);
  expect(errorCode(error)).toBe(code);
}

describe('ChatSessionService', () => {
  it('issues an ES256 token scoped to the table tenant', async () => {
    const { service, jwt } = createService();

    const session = await service.issue(QR_A, {});

    expect(session.sessionId).toBeDefined();
    const header = JSON.parse(
      Buffer.from(session.token.split('.')[0]!, 'base64url').toString(),
    ) as { alg: string };
    expect(header.alg).toBe('ES256');
    expect(jwt.decode(session.token)).toMatchObject({
      sub: session.sessionId,
      tid: TENANT_A,
      tbl: TABLE_A,
      qtv: qrTokenVersion(QR_A),
      iss: 'tumbass-api',
      aud: 'tumbass-chatbot',
    });
    expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now());
  });

  it('rejects unknown tables, disabled chatbots, and missing configuration', async () => {
    await expectCode(
      createService().service.issue('unknown'.padEnd(48, 'x'), {}),
      NotFoundException,
      'TABLE_NOT_FOUND',
    );
    await expectCode(
      createService({
        tenants: { [TENANT_A]: tenant(TENANT_A, { chatbotEnabled: false }) },
      }).service.issue(QR_A, {}),
      ForbiddenException,
      'CHATBOT_DISABLED',
    );
    await expectCode(
      createService({ configured: false }).service.issue(QR_A, {}),
      ServiceUnavailableException,
      'CHATBOT_NOT_CONFIGURED',
    );
  });

  it('keeps the session id when renewing with a recently expired token', async () => {
    const { service, jwt } = createService();
    const sessionId = randomUUID();
    const expired = await jwt.signAsync(
      {
        sub: sessionId,
        tid: TENANT_A,
        tbl: TABLE_A,
        qtv: qrTokenVersion(QR_A),
      },
      {
        algorithm: 'ES256',
        privateKey: keys.privateKey,
        issuer: 'tumbass-api',
        audience: 'tumbass-chatbot',
        expiresIn: -60,
      },
    );

    const renewed = await service.issue(QR_A, { previousToken: expired });

    expect(renewed.sessionId).toBe(sessionId);
  });

  it('starts a new session when the previous token belongs elsewhere', async () => {
    const { service } = createService();
    const fromTableB = await service.issue(QR_B, {});
    const forged = await new JwtService({}).signAsync(
      {
        sub: randomUUID(),
        tid: TENANT_A,
        tbl: TABLE_A,
        qtv: qrTokenVersion(QR_A),
      },
      {
        algorithm: 'ES256',
        privateKey: otherKeys.privateKey,
        issuer: 'tumbass-api',
        audience: 'tumbass-chatbot',
        expiresIn: 600,
      },
    );

    const crossTable = await service.issue(QR_A, {
      previousToken: fromTableB.token,
    });
    const crossKey = await service.issue(QR_A, { previousToken: forged });

    expect(crossTable.sessionId).not.toBe(fromTableB.sessionId);
    expect(crossKey.sessionId).not.toBe(
      new JwtService({}).decode<{ sub: string }>(forged).sub,
    );
  });

  describe('attributableSessionId', () => {
    const tableA = tables[0] as never;
    const sign = (
      claims: Record<string, unknown>,
      expiresIn: number,
      privateKey = keys.privateKey,
    ) =>
      new JwtService({}).signAsync(
        {
          sub: randomUUID(),
          tid: TENANT_A,
          tbl: TABLE_A,
          qtv: qrTokenVersion(QR_A),
          ...claims,
        },
        {
          algorithm: 'ES256',
          privateKey,
          issuer: 'tumbass-api',
          audience: 'tumbass-chatbot',
          expiresIn,
        },
      );

    it('returns the session of a token issued for this table', async () => {
      const { service } = createService();
      const session = await service.issue(QR_A, {});

      await expect(
        service.attributableSessionId(session.token, tableA),
      ).resolves.toBe(session.sessionId);
    });

    it('accepts a token expired within the 12 hour grace window only', async () => {
      const { service } = createService();
      const recent = await sign({}, -60 * 60);
      const stale = await sign({}, -13 * 60 * 60);

      await expect(
        service.attributableSessionId(recent, tableA),
      ).resolves.toEqual(expect.any(String));
      await expect(
        service.attributableSessionId(stale, tableA),
      ).resolves.toBeNull();
    });

    it('ignores tokens of another table, an old QR, or another key', async () => {
      const { service } = createService();
      const otherTable = (await service.issue(QR_B, {})).token;
      const oldQr = await sign(
        { qtv: qrTokenVersion('rotated'.padEnd(48, 'x')) },
        600,
      );
      const forged = await sign({}, 600, otherKeys.privateKey);

      for (const token of [otherTable, oldQr, forged, 'not-a-jwt']) {
        await expect(
          service.attributableSessionId(token, tableA),
        ).resolves.toBeNull();
      }
    });

    it('returns null when the chatbot is not configured', async () => {
      const { service } = createService({ configured: false });

      await expect(
        service.attributableSessionId(await sign({}, 600), tableA),
      ).resolves.toBeNull();
    });
  });

  it('rejects tokens signed with another key, HS256, or alg none', async () => {
    const { service } = createService();
    const claims = {
      sub: randomUUID(),
      tid: TENANT_A,
      tbl: TABLE_A,
      qtv: qrTokenVersion(QR_A),
    };
    const signOptions = {
      issuer: 'tumbass-api',
      audience: 'tumbass-chatbot',
      expiresIn: 600,
    };
    const otherKey = await new JwtService({}).signAsync(claims, {
      ...signOptions,
      algorithm: 'ES256',
      privateKey: otherKeys.privateKey,
    });
    const hmac = await new JwtService({}).signAsync(claims, {
      ...signOptions,
      algorithm: 'HS256',
      secret: 'attacker-chosen-hmac-secret-0123456789',
    });
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(
      JSON.stringify({
        ...claims,
        iss: 'tumbass-api',
        aud: 'tumbass-chatbot',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString('base64url')}.`;

    for (const token of [otherKey, hmac, unsigned]) {
      await expectCode(
        service.verify(token),
        UnauthorizedException,
        'CHAT_SESSION_INVALID',
      );
    }
  });

  it('reports expired tokens distinctly so the client can renew', async () => {
    const { service, jwt } = createService();
    const expired = await jwt.signAsync(
      {
        sub: randomUUID(),
        tid: TENANT_A,
        tbl: TABLE_A,
        qtv: qrTokenVersion(QR_A),
      },
      {
        algorithm: 'ES256',
        privateKey: keys.privateKey,
        issuer: 'tumbass-api',
        audience: 'tumbass-chatbot',
        expiresIn: -120,
      },
    );

    await expectCode(
      service.verify(expired),
      UnauthorizedException,
      'CHAT_SESSION_EXPIRED',
    );
  });

  it('resolves tenant and table only from the signed claims', async () => {
    const { service, tableFindOne } = createService();
    const { token, sessionId } = await service.issue(QR_A, {});

    const session = await service.resolve(token);

    expect(session.sessionId).toBe(sessionId);
    expect(session.tenant.id).toBe(TENANT_A);
    expect(session.table.id).toBe(TABLE_A);
    expect(tableFindOne).toHaveBeenLastCalledWith({
      where: { id: TABLE_A, tenantId: TENANT_A, isActive: true },
    });
  });

  it('revokes a token after QR rotation, table deactivation, or tenant changes', async () => {
    const { service } = createService();
    const { token } = await service.issue(QR_A, {});

    const rotated = createService({
      tableRows: [{ ...tables[0]!, qrToken: 'rotated'.padEnd(48, 'r') }],
    });
    const deactivated = createService({
      tableRows: [{ ...tables[0]!, isActive: false }],
    });
    const disabled = createService({
      tenants: { [TENANT_A]: tenant(TENANT_A, { chatbotEnabled: false }) },
    });
    const inactive = createService({
      tenants: {
        [TENANT_A]: tenant(TENANT_A, { status: TenantStatus.INACTIVE }),
      },
    });

    for (const candidate of [rotated, deactivated, disabled, inactive]) {
      await expectCode(
        candidate.service.resolve(token),
        UnauthorizedException,
        'CHAT_SESSION_REVOKED',
      );
    }
  });

  it('cannot read another tenant table by tampering with the table claim', async () => {
    const { service, jwt } = createService();
    // Token sah tenant A, tetapi menunjuk meja tenant B: lookup tetap memakai tid A.
    const mixed = await jwt.signAsync(
      {
        sub: randomUUID(),
        tid: TENANT_A,
        tbl: TABLE_B,
        qtv: qrTokenVersion(QR_B),
      },
      {
        algorithm: 'ES256',
        privateKey: keys.privateKey,
        issuer: 'tumbass-api',
        audience: 'tumbass-chatbot',
        expiresIn: 600,
      },
    );

    await expectCode(
      service.resolve(mixed),
      UnauthorizedException,
      'CHAT_SESSION_REVOKED',
    );
  });
});

describe('ChatbotServiceGuard', () => {
  function context(headers: Record<string, string>) {
    const request: Record<string, unknown> = { headers };
    return {
      request,
      context: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext,
    };
  }

  it('requires the service token before looking at the chat token', async () => {
    const { service, config } = createService();
    const resolve = vi.spyOn(service, 'resolve');
    const guard = new ChatbotServiceGuard(config as never, service);
    const { token } = await service.issue(QR_A, {});

    const cases: Array<Record<string, string>> = [
      { authorization: `Bearer ${token}` },
      { authorization: `Bearer ${token}`, 'x-service-token': 'wrong-token' },
    ];
    for (const headers of cases) {
      await expectCode(
        guard.canActivate(context(headers).context),
        UnauthorizedException,
        'CHATBOT_SERVICE_UNAUTHORIZED',
      );
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('rejects requests when the service token is not configured', async () => {
    const { service, config } = createService({ configured: false });
    const guard = new ChatbotServiceGuard(config as never, service);

    await expectCode(
      guard.canActivate(context({ 'x-service-token': SERVICE_TOKEN }).context),
      UnauthorizedException,
      'CHATBOT_SERVICE_UNAUTHORIZED',
    );
  });

  it('requires a bearer chat token and attaches the resolved session', async () => {
    const { service, config } = createService();
    const guard = new ChatbotServiceGuard(config as never, service);
    const { token } = await service.issue(QR_A, {});

    await expectCode(
      guard.canActivate(context({ 'x-service-token': SERVICE_TOKEN }).context),
      UnauthorizedException,
      'CHAT_SESSION_INVALID',
    );

    const valid = context({
      'x-service-token': SERVICE_TOKEN,
      authorization: `Bearer ${token}`,
    });
    await expect(guard.canActivate(valid.context)).resolves.toBe(true);
    expect(valid.request).toHaveProperty('chatSession.tenant.id', TENANT_A);
  });

  describe('fetchHistory', () => {
    it('rejects missing or malformed authorization header', async () => {
      const { service } = createService();
      await expectCode(
        service.fetchHistory(QR_A, undefined),
        UnauthorizedException,
        'CHAT_SESSION_INVALID',
      );
    });

    it('rejects a session token issued for a different table', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_B, {});
      await expectCode(
        service.fetchHistory(QR_A, `Bearer ${token}`),
        UnauthorizedException,
        'CHAT_SESSION_REVOKED',
      );
    });

    it('fetches history from the upstream chatbot service', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            pesan: [{ peran: 'pengguna', teks: 'halo', kartu: [] }],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      const result = await service.fetchHistory(QR_A, `Bearer ${token}`);

      expect(fetchSpy).toHaveBeenCalledWith(
        new URL('/v1/chat/history', 'https://chat.tumbass.my.id'),
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: expect.any(AbortSignal),
        },
      );
      expect(result).toEqual({
        pesan: [{ peran: 'pengguna', teks: 'halo', kartu: [] }],
      });
      fetchSpy.mockRestore();
    });

    it('reports an unavailable assistant when the history request times out', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValueOnce(
          new DOMException('The operation timed out.', 'TimeoutError'),
        );

      await expectCode(
        service.fetchHistory(QR_A, `Bearer ${token}`),
        ServiceUnavailableException,
        'UPSTREAM_UNAVAILABLE',
      );
      fetchSpy.mockRestore();
    });
  });

  describe('streamMessage', () => {
    const input = {
      message: 'halo',
      cart: [],
      clientMessageId: '123e4567-e89b-12d3-a456-426614174000',
    };

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    function harness() {
      const writes: string[] = [];
      const listeners: Record<string, () => void> = {};
      const res = {
        status: vi.fn(),
        setHeader: vi.fn(),
        flushHeaders: vi.fn(),
        send: vi.fn(),
        write: vi.fn((chunk: Uint8Array) => {
          writes.push(new TextDecoder().decode(chunk));
          return true;
        }),
        end: vi.fn(() => {
          res.writableEnded = true;
        }),
        writableEnded: false,
      };
      const req = {
        on: vi.fn((event: string, listener: () => void) => {
          listeners[event] = listener;
        }),
        off: vi.fn(),
      };
      return { writes, listeners, res, req };
    }

    /** Meniru fetch Node: abort membatalkan permintaan maupun body yang sedang dibaca. */
    function mockUpstream(
      start?: (controller: ReadableStreamDefaultController<Uint8Array>) => void,
    ) {
      const signals: AbortSignal[] = [];
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, init) => {
        const signal = init!.signal!;
        signals.push(signal);
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          if (!start) return;
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              signal.addEventListener('abort', () =>
                controller.error(signal.reason),
              );
              start(controller);
            },
          });
          resolve(
            new Response(body, {
              status: 200,
              headers: { 'Content-Type': 'text/event-stream' },
            }),
          );
        });
      });
      return signals;
    }

    const chunk = (text: string) => new TextEncoder().encode(text);

    it('fails with an unavailable assistant when upstream sends no headers', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const { res, req } = harness();
      const signals = mockUpstream();
      vi.useFakeTimers();

      const result = service
        .streamMessage(
          QR_A,
          `Bearer ${token}`,
          input,
          req as never,
          res as never,
        )
        .catch((caught: unknown) => caught);
      await vi.advanceTimersByTimeAsync(15_000);

      const error = await result;
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(errorCode(error)).toBe('UPSTREAM_UNAVAILABLE');
      expect(signals[0]!.aborted).toBe(true);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('ends the response when upstream goes silent mid-stream', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const { res, req, writes } = harness();
      const signals = mockUpstream((controller) =>
        controller.enqueue(chunk('event: status\ndata: {}\n\n')),
      );
      vi.useFakeTimers();

      const done = service.streamMessage(
        QR_A,
        `Bearer ${token}`,
        input,
        req as never,
        res as never,
      );
      await vi.advanceTimersByTimeAsync(44_000);
      expect(signals[0]!.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      await done;

      expect(signals[0]!.aborted).toBe(true);
      expect(writes).toEqual(['event: status\ndata: {}\n\n']);
      expect(res.end).toHaveBeenCalledOnce();
    });

    it('keeps a stream alive while heartbeats keep arriving', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const { res, req, writes } = harness();
      const signals = mockUpstream((controller) => {
        let beats = 0;
        const beat = () => {
          beats += 1;
          if (beats > 4) {
            controller.enqueue(chunk('event: selesai\ndata: {}\n\n'));
            controller.close();
            return;
          }
          controller.enqueue(chunk(': ping\n\n'));
          setTimeout(beat, 15_000);
        };
        setTimeout(beat, 15_000);
      });
      vi.useFakeTimers();

      const done = service.streamMessage(
        QR_A,
        `Bearer ${token}`,
        input,
        req as never,
        res as never,
      );
      await vi.advanceTimersByTimeAsync(75_000);
      await done;

      expect(signals[0]!.aborted).toBe(false);
      expect(writes.at(-1)).toBe('event: selesai\ndata: {}\n\n');
      expect(writes).toHaveLength(5);
      expect(res.end).toHaveBeenCalledOnce();
    });

    it('cancels upstream quietly when the customer disconnects', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const { res, req, listeners } = harness();
      const signals = mockUpstream();

      const done = service.streamMessage(
        QR_A,
        `Bearer ${token}`,
        input,
        req as never,
        res as never,
      );
      await vi.waitFor(() => expect(signals).toHaveLength(1));
      listeners.close!();

      await expect(done).resolves.toBeUndefined();
      expect(signals[0]!.aborted).toBe(true);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('pipes stream chunks from upstream to the response', async () => {
      const { service } = createService();
      const { token } = await service.issue(QR_A, {});
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('event: teks\ndata: {"delta":"hai"}\n\n'),
          );
          controller.close();
        },
      });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );

      const writes: string[] = [];
      const res = {
        status: vi.fn(),
        setHeader: vi.fn(),
        flushHeaders: vi.fn(),
        write: vi.fn((chunk: Uint8Array) => {
          writes.push(new TextDecoder().decode(chunk));
          return true;
        }),
        end: vi.fn(),
        writableEnded: false,
      };
      const req = {
        on: vi.fn(),
        off: vi.fn(),
      };

      await service.streamMessage(
        QR_A,
        `Bearer ${token}`,
        {
          message: 'halo',
          cart: [],
          clientMessageId: '123e4567-e89b-12d3-a456-426614174000',
        },
        req as never,
        res as never,
      );

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/event-stream; charset=utf-8',
      );
      expect(writes.join('')).toBe('event: teks\ndata: {"delta":"hai"}\n\n');
      expect(res.end).toHaveBeenCalled();
      fetchSpy.mockRestore();
    });
  });
});
