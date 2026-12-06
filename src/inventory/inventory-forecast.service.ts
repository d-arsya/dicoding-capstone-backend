import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { AppEnv } from '../config/env.schema.js';
import { RestaurantService } from '../restaurant/restaurant.service.js';
import { IngredientBaseUnit } from './entities/ingredient.entity.js';
import { IngredientService } from './ingredient.service.js';
import { addDays, formatLocalDate } from './inventory-mappers.js';

const HISTORY_DAYS = 90;
const DEFAULT_HORIZON_DAYS = 7;

interface AiIngredientForecast {
  id: string;
  group: string;
  reliable: boolean;
  daily: number[] | null;
  weeklyTotal: number | null;
  baselineDaily: number[] | null;
  note: string;
}

interface AiForecastResponse {
  asOfDate: string;
  dates: string[];
  horizonDays: number;
  items: AiIngredientForecast[];
  modelVersion: string;
  serviceLevel: number;
}

interface AiStockAdviceItem {
  id: string;
  name: string;
  group: string;
  shelfLifeDays: number;
  coverDays: number;
  need: number;
  safetyStock: number;
  targetStock: number;
  currentStock: number;
  suggestedPurchase: number;
  estimatedCostIdr: number;
  belowMinimumStock: boolean;
  reliable: boolean;
  note: string;
}

interface AiStockAdviceResponse {
  asOfDate: string;
  items: AiStockAdviceItem[];
  totalEstimatedCostIdr: number;
  modelVersion: string;
  serviceLevel: number;
}

export interface InventoryForecastItem {
  id: string;
  ingredientId: string;
  name: string;
  unit: IngredientBaseUnit;
  baseUnit: IngredientBaseUnit;
  currentStock: number;
  lowStockThreshold: number;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  shelfLifeDays: number;
  coverDays: number;
  group: string;
  reliable: boolean;
  dailyPredictions: number[];
  weeklyTotal: number;
  safetyStock: number;
  targetStock: number;
  suggestedPurchase: number;
  estimatedCostIdr: number;
  note: string;
}

export interface InventoryForecastOverview {
  asOfDate: string;
  dates: string[];
  horizonDays: number;
  modelVersion: string | null;
  serviceLevel: number;
  totalEstimatedCostIdr: number;
  items: InventoryForecastItem[];
}

function inferCategory(name: string, unit: IngredientBaseUnit): string {
  const lower = name.toLowerCase();
  if (/ayam|sapi|udang|cumi|ikan|telur|bebek/.test(lower)) return 'protein';
  if (
    /bawang|cabai|cabe|jahe|kunyit|kemiri|lengkuas|sereh|bumbu|kecap|saus|garam|gula/.test(
      lower,
    )
  ) {
    return 'bumbu';
  }
  if (/sayur|kangkung|tauge|kol|tomat|timun|jeruk|pisang|alpukat/.test(lower)) {
    return 'sayur_buah';
  }
  if (unit === IngredientBaseUnit.MILLILITER) return 'cair_minuman';
  return 'sembako';
}

@Injectable()
export class InventoryForecastService {
  private readonly logger = new Logger(InventoryForecastService.name);

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly dataSource: DataSource,
    private readonly restaurantService: RestaurantService,
    private readonly ingredientService: IngredientService,
  ) {}

  private resolveAiConfig(): { baseUrl: string; token: string } {
    const baseUrl =
      this.config.get('FORECAST_API_URL') ??
      this.config.get('SENTIMENT_API_URL') ??
      this.config.get('CHATBOT_URL');
    const token =
      this.config.get('FORECAST_SERVICE_TOKEN') ??
      this.config.get('SENTIMENT_SERVICE_TOKEN') ??
      this.config.get('CHATBOT_SERVICE_TOKEN');

    if (!baseUrl || !token) {
      throw new ServiceUnavailableException({
        code: 'FORECAST_UNCONFIGURED',
        message: 'Layanan prediksi kebutuhan bahan belum dikonfigurasi.',
      });
    }
    return { baseUrl: baseUrl.replace(/\/$/, ''), token };
  }

  async getForecast(
    tenantId: string,
    horizonDays = DEFAULT_HORIZON_DAYS,
  ): Promise<InventoryForecastOverview> {
    const clampedHorizon = Math.min(Math.max(1, horizonDays), 7);
    const tenantConfig = await this.restaurantService.getConfigEntity(tenantId);
    const timezone = tenantConfig.timezone;
    const asOfDate = formatLocalDate(new Date(), timezone);
    const startDate = addDays(asOfDate, -(HISTORY_DAYS - 1));

    const ingredientsPage = await this.ingredientService.listIngredients(
      tenantId,
      {
        page: 1,
        limit: 500,
        isActive: true,
      },
    );
    const ingredients = ingredientsPage.data;

    if (ingredients.length === 0) {
      const dates = Array.from({ length: clampedHorizon }, (_, idx) =>
        addDays(asOfDate, idx + 1),
      );
      return {
        asOfDate,
        dates,
        horizonDays: clampedHorizon,
        modelVersion: null,
        serviceLevel: 0.95,
        totalEstimatedCostIdr: 0,
        items: [],
      };
    }

    const historyDates = Array.from({ length: HISTORY_DAYS }, (_, idx) =>
      addDays(startDate, idx),
    );
    const dateIndex = new Map<string, number>(
      historyDates.map((d, idx) => [d, idx]),
    );

    const usageRows = (await this.dataSource.query(
      `SELECT
         "ingredient_id" AS "ingredientId",
         TO_CHAR("effective_at" AT TIME ZONE $2, 'YYYY-MM-DD') AS "localDate",
         SUM(ABS("quantity_delta"))::float AS "usedQty"
       FROM "stock_ledger_entries"
       WHERE "tenant_id" = $1
         AND "quantity_delta" < 0
         AND "movement_type" IN ('sale_consumed', 'opname_loss')
         AND ("effective_at" AT TIME ZONE $2)::date >= $3::date
         AND ("effective_at" AT TIME ZONE $2)::date <= $4::date
       GROUP BY "ingredient_id", TO_CHAR("effective_at" AT TIME ZONE $2, 'YYYY-MM-DD')`,
      [tenantId, timezone, startDate, asOfDate],
    )) as Array<{ ingredientId: string; localDate: string; usedQty: number }>;

    const costRows = (await this.dataSource.query(
      `SELECT
         "ingredient_id" AS "ingredientId",
         COALESCE(SUM("original_cost")::float / NULLIF(SUM("original_quantity"), 0), 0) AS "unitCost",
         COALESCE(
           ROUND(AVG(EXTRACT(EPOCH FROM (("expires_on"::timestamp) - "received_at")) / 86400.0))::int,
           14
         ) AS "avgShelfDays"
       FROM "stock_batches"
       WHERE "tenant_id" = $1
       GROUP BY "ingredient_id"`,
      [tenantId],
    )) as Array<{
      ingredientId: string;
      unitCost: number;
      avgShelfDays: number | null;
    }>;

    const costMap = new Map(costRows.map((row) => [row.ingredientId, row]));
    const usageMatrix = new Map<string, number[]>();
    for (const ing of ingredients) {
      usageMatrix.set(
        ing.id,
        Array.from({ length: HISTORY_DAYS }, () => 0),
      );
    }
    for (const row of usageRows) {
      const series = usageMatrix.get(row.ingredientId);
      const col = dateIndex.get(row.localDate);
      if (series && col !== undefined) {
        series[col] = Math.max(0, Number(row.usedQty) || 0);
      }
    }

    const requestBody = {
      tenantId,
      asOfDate,
      horizonDays: clampedHorizon,
      ingredients: ingredients.map((ing) => {
        const meta = costMap.get(ing.id);
        const shelfLifeDays = ing.requiresExpiry
          ? Math.min(Math.max(1, Number(meta?.avgShelfDays) || 7), 3650)
          : 30;
        return {
          id: ing.id,
          name: ing.name,
          category: inferCategory(ing.name, ing.baseUnit),
          unit: ing.baseUnit,
          shelfLifeDays,
          minimumStock: Math.max(0, ing.lowStockThreshold),
          unitCostIdr: Math.max(0, Number(meta?.unitCost) || 0),
          currentStock: Math.max(0, ing.stock.validQuantity),
          usage:
            usageMatrix.get(ing.id) ??
            Array.from({ length: HISTORY_DAYS }, () => 0),
        };
      }),
    };

    const { baseUrl, token } = this.resolveAiConfig();
    let predictData: AiForecastResponse;
    let adviceData: AiStockAdviceResponse;

    try {
      const [predictRes, adviceRes] = await Promise.all([
        fetch(`${baseUrl}/v1/internal/forecast/predict`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-service-token': token,
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(`${baseUrl}/v1/internal/forecast/stock-advice`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-service-token': token,
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(10_000),
        }),
      ]);

      if (!predictRes.ok || !adviceRes.ok) {
        const errText = await (!predictRes.ok ? predictRes : adviceRes).text();
        this.logger.error(
          `Forecast AI service returned HTTP ${predictRes.status}/${adviceRes.status}: ${errText}`,
        );
        throw new ServiceUnavailableException({
          code: 'FORECAST_UNAVAILABLE',
          message: 'Layanan prediksi kebutuhan bahan sedang tidak tersedia.',
        });
      }

      predictData = (await predictRes.json()) as AiForecastResponse;
      adviceData = (await adviceRes.json()) as AiStockAdviceResponse;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error('Failed to call AI forecast service', error);
      throw new ServiceUnavailableException({
        code: 'FORECAST_UNAVAILABLE',
        message: 'Gagal menghubungi layanan prediksi kebutuhan bahan.',
      });
    }

    const predMap = new Map(predictData.items.map((item) => [item.id, item]));
    const adviceMap = new Map(adviceData.items.map((item) => [item.id, item]));

    const items: InventoryForecastItem[] = ingredients.map((ing) => {
      const pred = predMap.get(ing.id);
      const adv = adviceMap.get(ing.id);
      const daily =
        pred?.daily ??
        pred?.baselineDaily ??
        Array.from({ length: clampedHorizon }, () => 0);
      const roundedDaily = daily.map((v) => Math.round(v * 100) / 100);
      const weeklyTotal =
        pred?.weeklyTotal != null
          ? Math.round(pred.weeklyTotal * 100) / 100
          : Math.round(roundedDaily.reduce((acc, v) => acc + v, 0) * 100) / 100;

      return {
        id: ing.id,
        ingredientId: ing.id,
        name: ing.name,
        unit: ing.baseUnit,
        baseUnit: ing.baseUnit,
        currentStock: ing.stock.validQuantity,
        lowStockThreshold: ing.lowStockThreshold,
        stockStatus: ing.stock.stockStatus as
          'in_stock' | 'low_stock' | 'out_of_stock',
        shelfLifeDays: adv?.shelfLifeDays ?? (ing.requiresExpiry ? 7 : 30),
        coverDays: adv?.coverDays ?? clampedHorizon,
        group: adv?.group ?? pred?.group ?? 'jarang',
        reliable: Boolean(adv?.reliable ?? pred?.reliable),
        dailyPredictions: roundedDaily,
        weeklyTotal,
        safetyStock: Math.round((adv?.safetyStock ?? 0) * 100) / 100,
        targetStock: Math.round((adv?.targetStock ?? 0) * 100) / 100,
        suggestedPurchase:
          Math.round((adv?.suggestedPurchase ?? 0) * 100) / 100,
        estimatedCostIdr: Math.round(adv?.estimatedCostIdr ?? 0),
        note: adv?.note || pred?.note || '',
      };
    });

    return {
      asOfDate: predictData.asOfDate,
      dates: predictData.dates,
      horizonDays: predictData.horizonDays,
      modelVersion: predictData.modelVersion,
      serviceLevel: predictData.serviceLevel,
      totalEstimatedCostIdr: adviceData.totalEstimatedCostIdr,
      items,
    };
  }
}
