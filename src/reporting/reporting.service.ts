import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { UserEntity } from '../auth/entities/user.entity.js';
import { PaginatedResult } from '../common/api-response.js';
import { IngredientEntity } from '../inventory/entities/ingredient.entity.js';
import {
  PurchaseEntity,
  PurchaseStatus,
} from '../inventory/entities/purchase.entity.js';
import { PurchaseItemEntity } from '../inventory/entities/purchase-item.entity.js';
import { StockBatchEntity } from '../inventory/entities/stock-batch.entity.js';
import { StockOpnameLineEntity } from '../inventory/entities/stock-opname-line.entity.js';
import {
  StockOpnameEntity,
  StockOpnameStatus,
} from '../inventory/entities/stock-opname.entity.js';
import { CashierShiftEntity } from '../orders/entities/cashier-shift.entity.js';
import { OrderItemEntity } from '../orders/entities/order-item.entity.js';
import {
  OrderEntity,
  OrderPaymentMethod,
  OrderPaymentStatus,
} from '../orders/entities/order.entity.js';
import { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import type {
  ReportingOverviewInput,
  ReportingShiftListInput,
} from './reporting.schemas.js';

interface Period {
  from: string;
  to: string;
  timezone: string;
}

// Cast to timestamp, not date: date AT TIME ZONE goes via the session timezone.
const PERIOD_START =
  'CAST(:from AS timestamp) AT TIME ZONE CAST(:timezone AS text)';
const PERIOD_END =
  "(CAST(:to AS date) + INTERVAL '1 day') AT TIME ZONE CAST(:timezone AS text)";

@Injectable()
export class ReportingService {
  constructor(private readonly dataSource: DataSource) {}

  async overview(tenantId: string, input: ReportingOverviewInput) {
    const generatedAt = new Date();
    const period = await this.period(tenantId, input, generatedAt);
    const result = await this.dataSource.transaction(
      'REPEATABLE READ',
      async (manager) => {
        const finance = await this.finance(manager, tenantId, period);
        const topItems = await this.topItems(manager, tenantId, period);
        const shifts = await this.shiftSummary(manager, tenantId, period);
        const purchases = await this.purchaseSummary(manager, tenantId, period);
        const stockOpname = await this.opnameSummary(manager, tenantId, period);
        const inventory = await this.inventory(
          manager,
          tenantId,
          period.timezone,
          generatedAt,
        );
        return {
          finance,
          topItems,
          shifts,
          purchases,
          stockOpname,
          inventory,
        };
      },
    );
    return {
      period: {
        ...period,
        generatedAt: generatedAt.toISOString(),
      },
      ...result,
    };
  }

  async shifts(tenantId: string, input: ReportingShiftListInput) {
    const period = await this.period(tenantId, input, new Date());
    const repository = this.dataSource.getRepository(CashierShiftEntity);
    const base = repository
      .createQueryBuilder('shift')
      .where('shift.tenant_id = :tenantId', { tenantId })
      .andWhere('shift.closed_at IS NOT NULL')
      .andWhere(`shift.closed_at >= ${PERIOD_START}`)
      .andWhere(`shift.closed_at < ${PERIOD_END}`)
      .setParameters(period);
    const total = await base.clone().getCount();
    const rows = (await base
      .leftJoin(
        UserEntity,
        'opened_user',
        'opened_user.id = shift.opened_by AND opened_user.tenant_id = shift.tenant_id',
      )
      .leftJoin(
        UserEntity,
        'closed_user',
        'closed_user.id = shift.closed_by AND closed_user.tenant_id = shift.tenant_id',
      )
      .select('shift.id', 'id')
      .addSelect('shift.opened_by', 'openedby')
      .addSelect('opened_user.display_name', 'openedname')
      .addSelect('shift.closed_by', 'closedby')
      .addSelect('closed_user.display_name', 'closedname')
      .addSelect('shift.opened_at', 'openedat')
      .addSelect('shift.closed_at', 'closedat')
      .addSelect('shift.opening_cash', 'openingcash')
      .addSelect('shift.cash_sales', 'cashsales')
      .addSelect('shift.qris_sales', 'qrissales')
      .addSelect('shift.transaction_count', 'transactioncount')
      .addSelect('shift.expected_cash', 'expectedcash')
      .addSelect('shift.counted_cash', 'countedcash')
      .addSelect('shift.variance', 'variance')
      .orderBy('shift.closed_at', 'DESC')
      .addOrderBy('shift.id', 'DESC')
      // TypeORM ignores skip/take on raw queries with joins; use offset/limit.
      .offset((input.page - 1) * input.limit)
      .limit(input.limit)
      .getRawMany()) as Array<Record<string, string | Date | null>>;
    return new PaginatedResult(
      rows.map((row) => ({
        id: String(row.id),
        openedBy: {
          id: String(row.openedby),
          displayName: row.openedname
            ? String(row.openedname)
            : 'Staf tidak tersedia',
        },
        closedBy: {
          id: String(row.closedby),
          displayName: row.closedname
            ? String(row.closedname)
            : 'Staf tidak tersedia',
        },
        openedAt: new Date(row.openedat!).toISOString(),
        closedAt: new Date(row.closedat!).toISOString(),
        openingCash: safeReportingInteger(row.openingcash),
        cashSales: safeReportingInteger(row.cashsales),
        qrisSales: safeReportingInteger(row.qrissales),
        totalSales:
          safeReportingInteger(row.cashsales) +
          safeReportingInteger(row.qrissales),
        transactionCount: safeReportingInteger(row.transactioncount),
        expectedCash: safeReportingInteger(row.expectedcash),
        countedCash: safeReportingInteger(row.countedcash),
        variance: safeReportingInteger(row.variance),
      })),
      { page: input.page, limit: input.limit, total },
    );
  }

  private async finance(
    manager: EntityManager,
    tenantId: string,
    period: Period,
  ) {
    const summary = (await this.paidOrders(manager, tenantId, period)
      .select('COUNT(*)', 'paidordercount')
      .addSelect('COALESCE(SUM(order.subtotal), 0)', 'salesbeforetax')
      .addSelect('COALESCE(SUM(order.tax_amount), 0)', 'taxcollected')
      .addSelect('COALESCE(SUM(order.grand_total), 0)', 'totalcollected')
      .addSelect(
        'COUNT(*) FILTER (WHERE order.hpp_complete IS TRUE)',
        'completeordercount',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE order.hpp_complete IS NOT TRUE)',
        'incompleteordercount',
      )
      .addSelect(
        'COALESCE(SUM(order.subtotal) FILTER (WHERE order.hpp_complete IS TRUE), 0)',
        'coveredsalesbeforetax',
      )
      .addSelect(
        'COALESCE(SUM(order.actual_hpp) FILTER (WHERE order.hpp_complete IS TRUE), 0)',
        'actualhpp',
      )
      .getRawOne()) as Record<string, string>;
    const paymentRows = (await this.paidOrders(manager, tenantId, period)
      .select('order.payment_method', 'method')
      .addSelect('COUNT(*)', 'ordercount')
      .addSelect('COALESCE(SUM(order.grand_total), 0)', 'amount')
      .groupBy('order.payment_method')
      .getRawMany()) as Array<Record<string, string>>;
    const dailyRows = (await this.paidOrders(manager, tenantId, period)
      .select(
        "TO_CHAR((order.paid_at AT TIME ZONE CAST(:timezone AS text))::date, 'YYYY-MM-DD')",
        'date',
      )
      .addSelect('COUNT(*)', 'paidordercount')
      .addSelect('COALESCE(SUM(order.subtotal), 0)', 'salesbeforetax')
      .groupBy('(order.paid_at AT TIME ZONE CAST(:timezone AS text))::date')
      .orderBy('(order.paid_at AT TIME ZONE CAST(:timezone AS text))::date')
      .getRawMany()) as Array<Record<string, string>>;
    const taxRows = (await this.paidOrders(manager, tenantId, period)
      .select('order.tax_rate_bps', 'ratebps')
      .addSelect('COUNT(*)', 'ordercount')
      .addSelect('COALESCE(SUM(order.subtotal), 0)', 'subtotal')
      .addSelect('COALESCE(SUM(order.tax_amount), 0)', 'taxamount')
      .groupBy('order.tax_rate_bps')
      .orderBy('order.tax_rate_bps')
      .getRawMany()) as Array<Record<string, string>>;

    const paidOrderCount = safeReportingInteger(summary.paidordercount);
    const salesBeforeTax = safeReportingInteger(summary.salesbeforetax);
    const completeOrderCount = safeReportingInteger(summary.completeordercount);
    const coveredSalesBeforeTax = safeReportingInteger(
      summary.coveredsalesbeforetax,
    );
    const actualHpp = safeReportingInteger(summary.actualhpp);
    const paymentByMethod = new Map(
      paymentRows.map((row) => [row.method, row]),
    );
    const dailyByDate = new Map(dailyRows.map((row) => [row.date, row]));
    return {
      paidOrderCount,
      salesBeforeTax,
      taxCollected: safeReportingInteger(summary.taxcollected),
      totalCollected: safeReportingInteger(summary.totalcollected),
      paymentBreakdown: [OrderPaymentMethod.CASH, OrderPaymentMethod.QRIS].map(
        (method) => ({
          method,
          orderCount: safeReportingInteger(
            paymentByMethod.get(method)?.ordercount,
          ),
          amount: safeReportingInteger(paymentByMethod.get(method)?.amount),
        }),
      ),
      dailySales: dateSequence(period.from, period.to).map((date) => ({
        date,
        paidOrderCount: safeReportingInteger(
          dailyByDate.get(date)?.paidordercount,
        ),
        salesBeforeTax: safeReportingInteger(
          dailyByDate.get(date)?.salesbeforetax,
        ),
      })),
      taxRecap: taxRows.map((row) => ({
        rateBps: safeReportingInteger(row.ratebps),
        orderCount: safeReportingInteger(row.ordercount),
        subtotal: safeReportingInteger(row.subtotal),
        taxAmount: safeReportingInteger(row.taxamount),
      })),
      hpp: {
        completeOrderCount,
        incompleteOrderCount: safeReportingInteger(
          summary.incompleteordercount,
        ),
        coveredSalesBeforeTax,
        actualHpp,
        estimatedGrossProfit: coveredSalesBeforeTax - actualHpp,
        orderCoverageBps: ratioBps(completeOrderCount, paidOrderCount),
        salesCoverageBps: ratioBps(coveredSalesBeforeTax, salesBeforeTax),
      },
    };
  }

  private async topItems(
    manager: EntityManager,
    tenantId: string,
    period: Period,
  ) {
    const rows = (await manager
      .getRepository(OrderItemEntity)
      .createQueryBuilder('item')
      .innerJoin(
        OrderEntity,
        'order',
        'order.id = item.order_id AND order.tenant_id = item.tenant_id',
      )
      .select('item.menu_item_id', 'menuitemid')
      // Latest snapshot so a renamed menu item stays one row.
      .addSelect(
        '(ARRAY_AGG(item.menu_name_snapshot ORDER BY order.paid_at DESC))[1]',
        'menuname',
      )
      .addSelect('SUM(item.quantity)', 'quantity')
      .addSelect('SUM(item.line_total)', 'salesbeforetax')
      .where('item.tenant_id = :tenantId', { tenantId })
      .andWhere('order.payment_status = :paid', {
        paid: OrderPaymentStatus.PAID,
      })
      .andWhere(`order.paid_at >= ${PERIOD_START}`)
      .andWhere(`order.paid_at < ${PERIOD_END}`)
      .setParameters(period)
      .groupBy('item.menu_item_id')
      .orderBy('SUM(item.quantity)', 'DESC')
      .addOrderBy('SUM(item.line_total)', 'DESC')
      .addOrderBy('item.menu_item_id', 'ASC')
      .limit(5)
      .getRawMany()) as Array<Record<string, string>>;
    return rows.map((row) => ({
      menuItemId: row.menuitemid,
      menuName: row.menuname,
      quantity: safeReportingInteger(row.quantity),
      salesBeforeTax: safeReportingInteger(row.salesbeforetax),
    }));
  }

  private async shiftSummary(
    manager: EntityManager,
    tenantId: string,
    period: Period,
  ) {
    const row = (await manager
      .getRepository(CashierShiftEntity)
      .createQueryBuilder('shift')
      .select('COUNT(*)', 'closedcount')
      .addSelect('COALESCE(SUM(shift.cash_sales), 0)', 'cashsales')
      .addSelect('COALESCE(SUM(shift.qris_sales), 0)', 'qrissales')
      .addSelect(
        'COALESCE(SUM(shift.transaction_count), 0)',
        'transactioncount',
      )
      .addSelect('COALESCE(SUM(shift.variance), 0)', 'totalvariance')
      .where('shift.tenant_id = :tenantId', { tenantId })
      .andWhere('shift.closed_at IS NOT NULL')
      .andWhere(`shift.closed_at >= ${PERIOD_START}`)
      .andWhere(`shift.closed_at < ${PERIOD_END}`)
      .setParameters(period)
      .getRawOne()) as Record<string, string>;
    return {
      closedCount: safeReportingInteger(row.closedcount),
      cashSales: safeReportingInteger(row.cashsales),
      qrisSales: safeReportingInteger(row.qrissales),
      transactionCount: safeReportingInteger(row.transactioncount),
      totalVariance: safeReportingInteger(row.totalvariance),
    };
  }

  private async purchaseSummary(
    manager: EntityManager,
    tenantId: string,
    period: Period,
  ) {
    const row = (await manager
      .getRepository(PurchaseEntity)
      .createQueryBuilder('purchase')
      .leftJoin(
        PurchaseItemEntity,
        'item',
        'item.purchase_id = purchase.id AND item.tenant_id = purchase.tenant_id',
      )
      .select('COUNT(DISTINCT purchase.id)', 'receivedcount')
      .addSelect('COALESCE(SUM(item.total_cost), 0)', 'totalcost')
      .where('purchase.tenant_id = :tenantId', { tenantId })
      .andWhere('purchase.status = :status', {
        status: PurchaseStatus.RECEIVED,
      })
      .andWhere('purchase.purchased_on >= CAST(:from AS date)')
      .andWhere('purchase.purchased_on <= CAST(:to AS date)')
      .setParameters(period)
      .getRawOne()) as Record<string, string>;
    return {
      receivedCount: safeReportingInteger(row.receivedcount),
      totalCost: safeReportingInteger(row.totalcost),
    };
  }

  private async opnameSummary(
    manager: EntityManager,
    tenantId: string,
    period: Period,
  ) {
    const row = (await manager
      .getRepository(StockOpnameEntity)
      .createQueryBuilder('opname')
      .leftJoin(
        StockOpnameLineEntity,
        'line',
        'line.stock_opname_id = opname.id AND line.tenant_id = opname.tenant_id',
      )
      .select('COUNT(DISTINCT opname.id)', 'postedcount')
      .addSelect(
        'COALESCE(SUM(line.cost_delta) FILTER (WHERE line.cost_delta > 0), 0)',
        'gaincost',
      )
      .addSelect(
        'COALESCE(-SUM(line.cost_delta) FILTER (WHERE line.cost_delta < 0), 0)',
        'losscost',
      )
      .addSelect('COALESCE(SUM(line.cost_delta), 0)', 'netcostdelta')
      .where('opname.tenant_id = :tenantId', { tenantId })
      .andWhere('opname.status = :status', {
        status: StockOpnameStatus.POSTED,
      })
      .andWhere(`opname.posted_at >= ${PERIOD_START}`)
      .andWhere(`opname.posted_at < ${PERIOD_END}`)
      .setParameters(period)
      .getRawOne()) as Record<string, string>;
    return {
      postedCount: safeReportingInteger(row.postedcount),
      gainCost: safeReportingInteger(row.gaincost),
      lossCost: safeReportingInteger(row.losscost),
      netCostDelta: safeReportingInteger(row.netcostdelta),
    };
  }

  private async inventory(
    manager: EntityManager,
    tenantId: string,
    timezone: string,
    now: Date,
  ) {
    const today = formatLocalDate(now, timezone);
    const criticalRows = (await manager
      .getRepository(IngredientEntity)
      .createQueryBuilder('ingredient')
      .leftJoin(
        StockBatchEntity,
        'batch',
        'batch.ingredient_id = ingredient.id AND batch.tenant_id = ingredient.tenant_id',
      )
      .select('ingredient.id', 'id')
      .addSelect('ingredient.name', 'name')
      .addSelect('ingredient.base_unit', 'baseunit')
      .addSelect('ingredient.low_stock_threshold', 'threshold')
      .addSelect(
        'COALESCE(SUM(CASE WHEN batch.remaining_quantity > 0 AND (batch.expires_on IS NULL OR batch.expires_on >= CAST(:today AS date)) THEN batch.remaining_quantity ELSE 0 END), 0)',
        'validquantity',
      )
      .where('ingredient.tenant_id = :tenantId', { tenantId })
      .andWhere('ingredient.is_active = true')
      .setParameter('today', today)
      .groupBy('ingredient.id')
      .addGroupBy('ingredient.name')
      .addGroupBy('ingredient.base_unit')
      .addGroupBy('ingredient.low_stock_threshold')
      .getRawMany()) as Array<Record<string, string>>;
    const critical = criticalRows
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        baseUnit: String(row.baseunit),
        validQuantity: safeReportingInteger(row.validquantity),
        lowStockThreshold: safeReportingInteger(row.threshold),
        status:
          safeReportingInteger(row.validquantity) === 0
            ? ('out_of_stock' as const)
            : ('low_stock' as const),
      }))
      .filter((row) => row.validQuantity <= row.lowStockThreshold)
      .sort(
        (left, right) =>
          Number(left.status !== 'out_of_stock') -
            Number(right.status !== 'out_of_stock') ||
          left.validQuantity - right.validQuantity ||
          left.name.localeCompare(right.name),
      );
    return {
      asOf: now.toISOString(),
      criticalCount: critical.length,
      criticalIngredients: critical.slice(0, 5),
      expired: await this.expirySummary(
        manager,
        tenantId,
        today,
        addDays(today, 7),
        'expired',
      ),
      expiringSoon: await this.expirySummary(
        manager,
        tenantId,
        today,
        addDays(today, 7),
        'soon',
      ),
    };
  }

  private async expirySummary(
    manager: EntityManager,
    tenantId: string,
    today: string,
    until: string,
    mode: 'expired' | 'soon',
  ) {
    const condition =
      mode === 'expired'
        ? 'batch.expires_on < CAST(:today AS date)'
        : 'batch.expires_on BETWEEN CAST(:today AS date) AND CAST(:until AS date)';
    const base = manager
      .getRepository(StockBatchEntity)
      .createQueryBuilder('batch')
      .innerJoin(
        IngredientEntity,
        'ingredient',
        'ingredient.id = batch.ingredient_id AND ingredient.tenant_id = batch.tenant_id',
      )
      .where('batch.tenant_id = :tenantId', { tenantId })
      .andWhere('batch.remaining_quantity > 0')
      .andWhere(condition)
      .setParameters({ today, until });
    const totals = (await base
      .clone()
      .select('COUNT(*)', 'batchcount')
      .addSelect('COUNT(DISTINCT batch.ingredient_id)', 'ingredientcount')
      .addSelect('COALESCE(SUM(batch.remaining_cost), 0)', 'remainingcost')
      .getRawOne()) as Record<string, string>;
    const rows = (await base
      .clone()
      .select('batch.id', 'id')
      .addSelect('batch.ingredient_id', 'ingredientid')
      .addSelect('ingredient.name', 'ingredientname')
      .addSelect('ingredient.base_unit', 'baseunit')
      .addSelect("TO_CHAR(batch.expires_on, 'YYYY-MM-DD')", 'expireson')
      .addSelect('batch.remaining_quantity', 'remainingquantity')
      .addSelect('batch.remaining_cost', 'remainingcost')
      .orderBy('batch.expires_on', 'ASC')
      .addOrderBy('ingredient.name', 'ASC')
      .addOrderBy('batch.id', 'ASC')
      .limit(5)
      .getRawMany()) as Array<Record<string, string>>;
    return {
      batchCount: safeReportingInteger(totals.batchcount),
      ingredientCount: safeReportingInteger(totals.ingredientcount),
      remainingCost: safeReportingInteger(totals.remainingcost),
      batches: rows.map((row) => ({
        id: row.id,
        ingredientId: row.ingredientid,
        ingredientName: row.ingredientname,
        baseUnit: row.baseunit,
        expiresOn: row.expireson,
        remainingQuantity: safeReportingInteger(row.remainingquantity),
        remainingCost: safeReportingInteger(row.remainingcost),
      })),
    };
  }

  private paidOrders(manager: EntityManager, tenantId: string, period: Period) {
    return manager
      .getRepository(OrderEntity)
      .createQueryBuilder('order')
      .where('order.tenant_id = :tenantId', { tenantId })
      .andWhere('order.payment_status = :paid', {
        paid: OrderPaymentStatus.PAID,
      })
      .andWhere(`order.paid_at >= ${PERIOD_START}`)
      .andWhere(`order.paid_at < ${PERIOD_END}`)
      .setParameters(period);
  }

  private async period(
    tenantId: string,
    input: ReportingOverviewInput,
    now: Date,
  ): Promise<Period> {
    const tenant = await this.dataSource
      .getRepository(RestaurantConfigEntity)
      .findOneBy({ id: tenantId });
    if (!tenant)
      throw new NotFoundException({
        code: 'TENANT_NOT_FOUND',
        message: 'Tenant tidak ditemukan',
      });
    const today = formatLocalDate(now, tenant.timezone);
    return {
      from: input.from ?? today,
      to: input.to ?? today,
      timezone: tenant.timezone,
    };
  }
}

export function safeReportingInteger(
  value: string | number | bigint | Date | null | undefined,
) {
  const number = Number(value ?? 0);
  if (!Number.isSafeInteger(number))
    throw new Error('Reporting value exceeds JSON safe integer range');
  return number;
}

export function formatLocalDate(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function dateSequence(from: string, to: string) {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function ratioBps(numerator: number, denominator: number) {
  return denominator === 0 ? 0 : Math.round((numerator * 10_000) / denominator);
}
