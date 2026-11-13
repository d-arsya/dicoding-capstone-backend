import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';
import { CatalogService } from '../src/catalog/catalog.service.js';
import { PublicCatalogController } from '../src/catalog/public-catalog.controller.js';
import { PublicTablesController } from '../src/tables/tables.controller.js';
import { TablesService } from '../src/tables/tables.service.js';

describe('public master data controllers (HTTP)', () => {
  let application: INestApplication;
  const catalogService = { getPublicCatalog: vi.fn() };
  const tablesService = { resolvePublicToken: vi.fn() };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicCatalogController, PublicTablesController],
      providers: [
        { provide: CatalogService, useValue: catalogService },
        { provide: TablesService, useValue: tablesService },
      ],
    }).compile();
    application = module.createNestApplication();
    application.useGlobalInterceptors(new ApiResponseInterceptor());
    catalogService.getPublicCatalog.mockResolvedValue({
      generatedAt: '2026-11-10T00:00:00.000Z',
      categories: [],
    });
    tablesService.resolvePublicToken.mockResolvedValue({
      code: 'M01',
      name: 'Meja 01',
    });
    await application.init();
  });

  afterEach(async () => {
    await application.close();
    vi.clearAllMocks();
  });

  it('returns public catalog with no-store cache control', async () => {
    const response = await request(application.getHttpServer()).get(
      '/public/tables/token-token-token-token/catalog',
    );
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.success).toBe(true);
    expect(response.body.data.categories).toEqual([]);
    expect(catalogService.getPublicCatalog).toHaveBeenCalledWith(
      'token-token-token-token',
    );
  });

  it('resolves a public table token without authentication', async () => {
    const response = await request(application.getHttpServer()).get(
      '/public/tables/token-token-token-token',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.code).toBe('M01');
  });
});
