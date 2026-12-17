import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AuthGuard,
  RolesGuard,
  SessionGuard,
} from '../src/auth/auth.guards.js';
import { AuthService } from '../src/auth/auth.service.js';
import { UserRole, UserStatus } from '../src/auth/auth.types.js';
import { CategoryService } from '../src/catalog/category.service.js';
import { CategoryController } from '../src/catalog/catalog.controller.js';
import { ComplaintsService } from '../src/complaints/complaints.service.js';
import {
  CashierComplaintsController,
  ComplaintsController,
} from '../src/complaints/complaints.controller.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { IngredientService } from '../src/inventory/ingredient.service.js';
import {
  IngredientController,
  PurchaseController,
} from '../src/inventory/inventory.controller.js';
import { PurchaseService } from '../src/inventory/purchase.service.js';
import { StockOpnameController } from '../src/inventory/stock-opname.controller.js';
import { StockOpnameService } from '../src/inventory/stock-opname.service.js';
import { MidtransService } from '../src/integrations/midtrans/midtrans.service.js';
import { OrderEntity } from '../src/orders/entities/order.entity.js';
import {
  PaymentEntity,
  PaymentProvider,
} from '../src/orders/entities/payment.entity.js';
import { PlatformAuthService } from '../src/platform/platform-auth.service.js';
import { PlatformController } from '../src/platform/platform.controller.js';
import { PlatformGuard } from '../src/platform/platform.guard.js';
import { PlatformService } from '../src/platform/platform.service.js';
import {
  CashierRecommendationController,
  RecommendationSettingsController,
} from '../src/recommendation/recommendation.controller.js';
import { RecommendationService } from '../src/recommendation/recommendation.service.js';
import { RecommendationSettingsService } from '../src/recommendation/recommendation-settings.service.js';
import { AssistantReportingService } from '../src/reporting/assistant-reporting.service.js';
import { ReportingController } from '../src/reporting/reporting.controller.js';
import { ReportingService } from '../src/reporting/reporting.service.js';
import { RestaurantController } from '../src/restaurant/restaurant.controller.js';
import { RestaurantService } from '../src/restaurant/restaurant.service.js';
import { ReviewsController } from '../src/reviews/reviews.controller.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import { PlatformSentimentService } from '../src/reviews/platform-sentiment.service.js';
import { StaffController } from '../src/staff/staff.controller.js';
import { StaffService } from '../src/staff/staff.service.js';
import { TablesController } from '../src/tables/tables.controller.js';
import { TablesService } from '../src/tables/tables.service.js';
import { WebhooksController } from '../src/webhooks/webhooks.controller.js';

const tenantId = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const otherTenantId = '5d1f5d21-6d61-4b7c-9c3e-4f4a2a5db002';
const id = '00000000-0000-4000-8000-000000000001';
const root = '/api/v1';

describe('tenant HTTP API authorization matrix', () => {
  let app: INestApplication;
  const services = {
    restaurant: { getConfig: vi.fn().mockResolvedValue({ id: tenantId }) },
    category: { listCategories: vi.fn() },
    tables: { list: vi.fn() },
    ingredient: {
      listIngredients: vi.fn().mockResolvedValue({ data: [], meta: {} }),
      createIngredient: vi.fn(),
    },
    purchase: { listPurchases: vi.fn(), createPurchase: vi.fn() },
    stockOpname: { list: vi.fn(), create: vi.fn() },
    reporting: { overview: vi.fn(), shifts: vi.fn() },
    assistant: { owner: vi.fn().mockResolvedValue({}) },
    reviews: {
      list: vi.fn(),
      summary: vi.fn(),
      exportLabeledDataset: vi.fn(),
      setManualSentiment: vi.fn(),
      retrySentiment: vi.fn(),
    },
    recommendationSettings: {
      get: vi.fn().mockResolvedValue({}),
      setCategoryRole: vi.fn(),
      setMenu: vi.fn(),
    },
    recommendation: {
      tenantById: vi.fn().mockResolvedValue({ tenantId }),
      recommend: vi.fn().mockResolvedValue({}),
    },
    complaints: {
      history: vi.fn(),
      summary: vi.fn(),
      active: vi.fn().mockResolvedValue({ items: [] }),
    },
  };
  const auth = {
    verifyAccessToken: vi.fn(async (token: string) => ({
      sub: `${token}-user`,
      tid: token.startsWith('other-') ? otherTenantId : tenantId,
      sid: `${token}-session`,
      role: token.replace('other-', '').replace('-token', '') as UserRole,
      jti: `${token}-jti`,
      typ: 'access' as const,
    })),
    getAuthenticatedUser: vi.fn(
      async (payload: { role: UserRole; tid: string }) => ({
        id,
        tenantId: payload.tid,
        email: `${payload.role}@example.test`,
        displayName: payload.role,
        role: payload.role,
        status: UserStatus.ACTIVE,
        sessionId: 'session-id',
        mustChangePassword: false,
      }),
    ),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        RestaurantController,
        CategoryController,
        TablesController,
        IngredientController,
        PurchaseController,
        StockOpnameController,
        ReportingController,
        ReviewsController,
        RecommendationSettingsController,
        CashierRecommendationController,
        ComplaintsController,
        CashierComplaintsController,
        StaffController,
      ],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: RestaurantService, useValue: services.restaurant },
        { provide: CategoryService, useValue: services.category },
        { provide: TablesService, useValue: services.tables },
        { provide: IngredientService, useValue: services.ingredient },
        { provide: PurchaseService, useValue: services.purchase },
        { provide: StockOpnameService, useValue: services.stockOpname },
        { provide: ReportingService, useValue: services.reporting },
        { provide: AssistantReportingService, useValue: services.assistant },
        { provide: ReviewsService, useValue: services.reviews },
        {
          provide: RecommendationSettingsService,
          useValue: services.recommendationSettings,
        },
        { provide: RecommendationService, useValue: services.recommendation },
        { provide: ComplaintsService, useValue: services.complaints },
        {
          provide: DataSource,
          useValue: {
            getRepository: () => {
              throw new Error('Unexpected staff repository access');
            },
          },
        },
        StaffService,
        AuthGuard,
        SessionGuard,
        RolesGuard,
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(
      (req: { surfaceContext?: unknown }, _res: unknown, next: () => void) => {
        req.surfaceContext = {
          surface: 'tenant',
          hostname: 'banyubening.tumbass.localhost',
          tenant: { id: tenantId },
        };
        next();
      },
    );
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each([
    '/restaurant-config',
    '/restaurant-config/info',
    '/restaurant-config/tax-rates',
    '/categories',
    '/tables',
    '/ingredients',
    '/purchases',
    '/stock-opnames',
    '/reports/overview',
    '/reports/shifts',
    '/reports/assistant',
    '/reviews',
    '/reviews/summary',
    '/reviews/export',
    '/recommendation-settings',
    '/cashier/recommendations',
    '/complaints',
    '/complaints/summary',
    '/cashier/complaints',
    '/staff',
  ])(
    'rejects anonymous GET %s before calling the business service',
    async (path) => {
      const response = await request(app.getHttpServer()).get(`${root}${path}`);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('MISSING_ACCESS_TOKEN');
    },
  );

  it.each([
    '/restaurant-config',
    '/restaurant-config/tax-rates',
    '/categories',
    '/tables',
    '/ingredients',
    '/purchases',
    '/stock-opnames',
    '/reports/overview',
    '/reports/shifts',
    '/reports/assistant',
    '/reviews',
    '/reviews/summary',
    '/recommendation-settings',
    '/complaints',
    '/complaints/summary',
  ])('rejects cashier GET %s with role guard', async (path) => {
    const response = await request(app.getHttpServer())
      .get(`${root}${path}`)
      .set('Cookie', 'access_token=cashier-token');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('allows owner read paths and rejects Admin-only settings and inventory paths', async () => {
    const server = app.getHttpServer();
    const owner = 'access_token=owner-token';
    const config = await request(server)
      .get(`${root}/restaurant-config`)
      .set('Cookie', owner);
    expect(config.status).toBe(200);
    expect(services.restaurant.getConfig).toHaveBeenCalledWith(tenantId);
    const ingredients = await request(server)
      .get(`${root}/ingredients`)
      .set('Cookie', owner);
    expect(ingredients.status).toBe(200);
    expect(services.ingredient.listIngredients).toHaveBeenCalledWith(
      tenantId,
      expect.any(Object),
    );
    for (const path of ['/categories', '/tables']) {
      const response = await request(server)
        .get(`${root}${path}`)
        .set('Cookie', owner);
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
    }
    for (const path of ['/ingredients', '/purchases', '/stock-opnames']) {
      const response = await request(server)
        .post(`${root}${path}`)
        .set('Cookie', owner)
        .send({});
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
    }
  });

  it('forbids Admin finance but allows assistant reporting and validates Owner date ranges', async () => {
    const server = app.getHttpServer();
    for (const path of ['/reports/overview', '/reports/shifts']) {
      const response = await request(server)
        .get(`${root}${path}`)
        .set('Cookie', 'access_token=admin-token');
      expect(response.status).toBe(403);
    }
    const assistant = await request(server)
      .get(`${root}/reports/assistant`)
      .set('Cookie', 'access_token=admin-token');
    expect(assistant.status).toBe(200);
    for (const path of [
      '/reports/overview?from=2026-12-10&to=2026-12-01',
      '/reports/overview?from=2025-01-01&to=2026-12-01',
      '/reports/assistant?from=2026-10-01&to=2026-12-01',
    ]) {
      const response = await request(server)
        .get(`${root}${path}`)
        .set('Cookie', 'access_token=owner-token');
      expect(response.status).toBe(400);
    }
  });

  it('enforces Owner read-only review and recommendation curation access', async () => {
    const server = app.getHttpServer();
    const owner = 'access_token=owner-token';
    expect(
      (
        await request(server)
          .get(`${root}/recommendation-settings`)
          .set('Cookie', owner)
      ).status,
    ).toBe(200);
    for (const [method, path] of [
      ['patch', `/reviews/${id}/sentiment`],
      ['post', `/reviews/${id}/retry-sentiment`],
      ['patch', `/recommendation-settings/categories/${id}`],
      ['put', `/recommendation-settings/menu-items/${id}`],
    ] as const) {
      const response = await request(server)
        [method](`${root}${path}`)
        .set('Cookie', owner)
        .send({});
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN_ROLE');
    }
    expect(
      (
        await request(server)
          .get(`${root}/recommendation-settings`)
          .set('Cookie', 'access_token=cashier-token')
      ).status,
    ).toBe(403);
    expect(
      (
        await request(server)
          .get(`${root}/cashier/recommendations`)
          .set('Cookie', 'access_token=cashier-token')
      ).status,
    ).toBe(200);
  });

  it('rejects a token issued for a different tenant hostname before service access', async () => {
    const response = await request(app.getHttpServer())
      .get(`${root}/reports/overview`)
      .set('Cookie', 'access_token=other-owner-token');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('TENANT_HOST_MISMATCH');
  });

  it('returns an empty staff list for a cashier and forbids cross-role creation', async () => {
    const server = app.getHttpServer();
    const listed = await request(server)
      .get(`${root}/staff`)
      .set('Cookie', 'access_token=cashier-token');
    expect(listed.status).toBe(200);
    expect(listed.body.data).toEqual([]);
    expect(listed.body.meta.total).toBe(0);
    for (const [actor, role] of [
      ['cashier', UserRole.CASHIER],
      ['admin', UserRole.ADMIN],
      ['owner', UserRole.CASHIER],
    ] as const) {
      const response = await request(server)
        .post(`${root}/staff`)
        .set('Cookie', `access_token=${actor}-token`)
        .send({
          email: 'new@example.test',
          displayName: 'New Staff',
          role,
          password: 'password123',
          pin: '1234',
        });
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('STAFF_SCOPE_FORBIDDEN');
    }
  });
});

describe('public webhook HTTP validation', () => {
  let app: INestApplication;
  const orderId = 'a0000000-0000-4000-8000-000000000001';
  const lookup = vi.fn(async (entity: unknown) => {
    if (entity === OrderEntity) return { id: orderId, tenantId };
    if (entity === PaymentEntity)
      return { orderId, tenantId, paymentProvider: PaymentProvider.MANUAL };
    throw new Error('Unexpected repository lookup');
  });

  beforeAll(async () => {
    const dataSource = {
      getRepository: (entity: unknown) => ({
        findOne: () => lookup(entity),
      }),
    };
    const midtrans = new MidtransService(
      dataSource as never,
      {} as never,
      {} as never,
    );
    const module = await Test.createTestingModule({
      controllers: [WebhooksController],
      providers: [{ provide: MidtransService, useValue: midtrans }],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unknown providers and malformed Midtrans payloads before payment lookup', async () => {
    const server = app.getHttpServer();
    const unknown = await request(server)
      .post(`${root}/webhooks/unknown`)
      .send({});
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('UNKNOWN_WEBHOOK_TYPE');
    const malformed = await request(server)
      .post(`${root}/webhooks/midtrans`)
      .send({ order_id: 'invalid' });
    expect(malformed.status).toBe(400);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('rejects a valid Midtrans payload for an order with manual cash payment', async () => {
    const response = await request(app.getHttpServer())
      .post(`${root}/webhooks/midtrans`)
      .send({
        order_id: orderId,
        status_code: '200',
        gross_amount: '11000.00',
        signature_key: 'test-signature',
        transaction_status: 'settlement',
        transaction_id: 'test-transaction',
      });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('MIDTRANS_PAYMENT_MISMATCH');
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});

describe('platform HTTP API authorization', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PlatformController],
      providers: [
        {
          provide: ConfigService,
          useValue: new ConfigService({
            PLATFORM_ADMIN_EMAIL: 'platform@example.test',
            PLATFORM_SESSION_SECRET: 'platform-test-secret-0123456789012345',
          }),
        },
        JwtService,
        PlatformAuthService,
        PlatformGuard,
        { provide: PlatformService, useValue: {} },
        { provide: AssistantReportingService, useValue: {} },
        { provide: PlatformSentimentService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(
      (req: { surfaceContext?: unknown }, _res: unknown, next: () => void) => {
        req.surfaceContext = {
          surface: 'platform',
          hostname: 'admin.tumbass.localhost',
          tenant: null,
        };
        next();
      },
    );
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each(['/me', '/tenants', '/sentiment', '/assistant-usage'])(
    'rejects unauthenticated platform GET %s with HTTP 401',
    async (path) => {
      const response = await request(app.getHttpServer()).get(
        `${root}/platform${path}`,
      );
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('PLATFORM_SESSION_INVALID');
    },
  );
});
