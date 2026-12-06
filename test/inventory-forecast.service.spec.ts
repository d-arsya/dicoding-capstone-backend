import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IngredientBaseUnit } from '../src/inventory/entities/ingredient.entity.js';
import { InventoryForecastService } from '../src/inventory/inventory-forecast.service.js';

function createForecastService(options: {
  env?: Record<string, string | undefined>;
  ingredients?: Array<{
    id: string;
    name: string;
    baseUnit: IngredientBaseUnit;
    requiresExpiry: boolean;
    lowStockThreshold: number;
    stock: { validQuantity: number; stockStatus: string };
  }>;
  usageRows?: Array<{
    ingredientId: string;
    localDate: string;
    usedQty: number;
  }>;
  costRows?: Array<{
    ingredientId: string;
    unitCost: number;
    avgShelfDays: number | null;
  }>;
}) {
  const envMap: Record<string, string | undefined> = {
    FORECAST_API_URL: 'http://ai.internal:8000',
    FORECAST_SERVICE_TOKEN: 'secret-token',
    ...options.env,
  };
  const config = {
    get: vi.fn((key: string) => envMap[key]),
  };
  const dataSource = {
    query: vi
      .fn()
      .mockResolvedValueOnce(options.usageRows ?? [])
      .mockResolvedValueOnce(options.costRows ?? []),
  };
  const restaurantService = {
    getConfigEntity: vi.fn().mockResolvedValue({ timezone: 'Asia/Jakarta' }),
  };
  const ingredientService = {
    listIngredients: vi.fn().mockResolvedValue({
      data: options.ingredients ?? [],
    }),
  };

  return new InventoryForecastService(
    config as never,
    dataSource as never,
    restaurantService as never,
    ingredientService as never,
  );
}

describe('InventoryForecastService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns empty items without calling AI upstream when tenant has no active ingredients', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const service = createForecastService({ ingredients: [] });

    const result = await service.getForecast('tenant-1', 7);

    expect(result.items).toEqual([]);
    expect(result.dates).toHaveLength(7);
    expect(result.modelVersion).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('throws FORECAST_UNCONFIGURED when AI URL or token is missing', async () => {
    const service = createForecastService({
      env: {
        FORECAST_API_URL: undefined,
        SENTIMENT_API_URL: undefined,
        CHATBOT_URL: undefined,
      },
      ingredients: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Ayam Fillet',
          baseUnit: IngredientBaseUnit.GRAM,
          requiresExpiry: true,
          lowStockThreshold: 200,
          stock: { validQuantity: 500, stockStatus: 'in_stock' },
        },
      ],
    });

    await expect(service.getForecast('tenant-1', 7)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('combines predict and stock-advice responses with compatible id/ingredientId and unit/baseUnit fields', async () => {
    const ingId = '22222222-2222-4222-8222-222222222222';
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            asOfDate: '2026-12-06',
            dates: [
              '2026-12-07',
              '2026-12-08',
              '2026-12-09',
              '2026-12-10',
              '2026-12-11',
              '2026-12-12',
              '2026-12-13',
            ],
            horizonDays: 7,
            modelVersion: 'forecast-v1.0.0',
            serviceLevel: 0.95,
            items: [
              {
                id: ingId,
                group: 'rutin',
                reliable: true,
                daily: [100, 110, 90, 100, 120, 150, 130],
                weeklyTotal: 800,
                baselineDaily: [100, 100, 100, 100, 100, 100, 100],
                note: '',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            asOfDate: '2026-12-06',
            modelVersion: 'forecast-v1.0.0',
            serviceLevel: 0.95,
            totalEstimatedCostIdr: 45_000,
            items: [
              {
                id: ingId,
                name: 'Ayam Fillet',
                group: 'rutin',
                shelfLifeDays: 5,
                coverDays: 5,
                need: 520,
                safetyStock: 85.456,
                targetStock: 605.456,
                currentStock: 150,
                suggestedPurchase: 500,
                estimatedCostIdr: 45_000,
                belowMinimumStock: true,
                reliable: true,
                note: 'Cakupan disesuaikan umur simpan',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const service = createForecastService({
      ingredients: [
        {
          id: ingId,
          name: 'Ayam Fillet',
          baseUnit: IngredientBaseUnit.GRAM,
          requiresExpiry: true,
          lowStockThreshold: 200,
          stock: { validQuantity: 150, stockStatus: 'low_stock' },
        },
      ],
      costRows: [{ ingredientId: ingId, unitCost: 90, avgShelfDays: 5 }],
    });

    const overview = await service.getForecast('tenant-1', 7);

    expect(overview.modelVersion).toBe('forecast-v1.0.0');
    expect(overview.totalEstimatedCostIdr).toBe(45_000);
    expect(overview.items).toHaveLength(1);
    expect(overview.items[0]).toMatchObject({
      id: ingId,
      ingredientId: ingId,
      name: 'Ayam Fillet',
      unit: IngredientBaseUnit.GRAM,
      baseUnit: IngredientBaseUnit.GRAM,
      weeklyTotal: 800,
      safetyStock: 85.46,
      targetStock: 605.46,
      suggestedPurchase: 500,
      estimatedCostIdr: 45_000,
    });
  });

  it('throws FORECAST_UNAVAILABLE when upstream AI returns non-OK HTTP status', async () => {
    const ingId = '33333333-3333-4333-8333-333333333333';
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Unprocessable', { status: 422 }))
      .mockResolvedValueOnce(new Response('Unprocessable', { status: 422 }));

    const service = createForecastService({
      ingredients: [
        {
          id: ingId,
          name: 'Bawang Merah',
          baseUnit: IngredientBaseUnit.GRAM,
          requiresExpiry: false,
          lowStockThreshold: 100,
          stock: { validQuantity: 300, stockStatus: 'in_stock' },
        },
      ],
    });

    await expect(service.getForecast('tenant-1', 7)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
