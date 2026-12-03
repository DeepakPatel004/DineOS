import { notFound } from '../../common/errors/AppError.js';
import { roundHalfUp2, toDecimal, toMoneyNumber } from '../../common/money/money.js';

export function createDashboardService({ dashboardRepo, dbPool }) {
  async function resolveBrandTargetOutlets({ actor, outletId }) {
    const allOutlets = await dashboardRepo.findBrandOutlets(dbPool, actor.brandId);
    if (!outletId || outletId === 'ALL') {
      return allOutlets;
    }

    const match = allOutlets.find((o) => o.id === outletId);
    if (!match) {
      throw notFound('Outlet not found.');
    }
    return [match];
  }

  return {
    async getMetrics({ actor, query = {} }) {
      const targetOutlets = await resolveBrandTargetOutlets({
        actor,
        outletId: query.outletId,
      });

      const outletIds = targetOutlets.map((o) => o.id);
      if (outletIds.length === 0) {
        return {
          range: query.range || 'TODAY',
          outletId: query.outletId || 'ALL',
          collectedRevenue: 0,
          closedOrderCount: 0,
          averageOrderValue: 0,
          taxCollected: 0,
          discountTotal: 0,
          paymentBreakdown: { CASH: 0, UPI: 0, CARD: 0 },
          openOrdersCount: 0,
          pendingKotsCount: 0,
          lowStockCount: 0,
          outletBreakdown: [],
        };
      }

      const rows = await dashboardRepo.getDashboardMetricsBundle(dbPool, {
        brandId: actor.brandId,
        outletIds,
        range: query.range || 'TODAY',
        from: query.from || null,
        to: query.to || null,
      });

      let cashTotal = toDecimal(0);
      let upiTotal = toDecimal(0);
      let cardTotal = toDecimal(0);
      let taxTotal = toDecimal(0);
      let discountTotal = toDecimal(0);
      let closedOrderCount = 0;
      let openOrdersCount = 0;
      let pendingKotsCount = 0;
      let lowStockCount = 0;

      const outletBreakdown = rows.map((r) => {
        const cash = toDecimal(r.cash_total);
        const upi = toDecimal(r.upi_total);
        const card = toDecimal(r.card_total);
        const collected = roundHalfUp2(r.collected_total);

        cashTotal = cashTotal.plus(cash);
        upiTotal = upiTotal.plus(upi);
        cardTotal = cardTotal.plus(card);
        taxTotal = taxTotal.plus(toDecimal(r.closed_tax_amount));
        discountTotal = discountTotal.plus(toDecimal(r.closed_discount_amount));
        closedOrderCount += r.closed_orders;
        openOrdersCount += r.open_orders;
        pendingKotsCount += r.pending_kots;
        lowStockCount += r.low_stock_count;

        return {
          outletId: r.outlet_id,
          outletName: r.outlet_name,
          code: r.code,
          address: r.address,
          isActive: Boolean(r.is_active),
          collectedRevenue: toMoneyNumber(collected),
          closedOrders: r.closed_orders,
          openOrders: r.open_orders,
          pendingKots: r.pending_kots,
          lowStockCount: r.low_stock_count,
          tableCount: r.table_count,
          totalSeats: r.total_seats,
          paymentBreakdown: {
            CASH: toMoneyNumber(cash),
            UPI: toMoneyNumber(upi),
            CARD: toMoneyNumber(card),
          },
        };
      });

      const collectedDec = roundHalfUp2(cashTotal.plus(upiTotal).plus(cardTotal));
      const aovDec =
        closedOrderCount > 0
          ? roundHalfUp2(collectedDec.div(closedOrderCount))
          : toDecimal(0);

      return {
        range: query.range || 'TODAY',
        outletId: query.outletId || 'ALL',
        collectedRevenue: toMoneyNumber(collectedDec),
        closedOrderCount,
        averageOrderValue: toMoneyNumber(aovDec),
        taxCollected: toMoneyNumber(taxTotal),
        discountTotal: toMoneyNumber(discountTotal),
        paymentBreakdown: {
          CASH: toMoneyNumber(cashTotal),
          UPI: toMoneyNumber(upiTotal),
          CARD: toMoneyNumber(cardTotal),
        },
        openOrdersCount,
        pendingKotsCount,
        lowStockCount,
        outletBreakdown,
      };
    },

    async getTopItems({ actor, query = {} }) {
      const targetOutlets = await resolveBrandTargetOutlets({
        actor,
        outletId: query.outletId,
      });

      const outletIds = targetOutlets.map((o) => o.id);
      if (outletIds.length === 0) {
        return [];
      }

      const rows = await dashboardRepo.getTopSellingItems(dbPool, {
        outletIds,
        range: query.range || 'TODAY',
        from: query.from || null,
        to: query.to || null,
        limit: query.limit || 10,
      });

      return rows.map((r) => ({
        menuItemId: r.menu_item_id,
        itemName: r.item_name,
        quantitySold: r.quantity_sold,
        netRevenue: Number(r.net_revenue),
        taxCollected: Number(r.tax_collected),
        grossRevenue: Number(r.gross_revenue),
      }));
    },

    async getReconciliation() {
      const counts = await dashboardRepo.getReconciliationStatus(dbPool);
      const healthy =
        counts.inventory_mismatches === 0 &&
        counts.order_line_mismatches === 0 &&
        counts.bill_mismatches === 0;

      return {
        healthy,
        mismatches: {
          inventory: counts.inventory_mismatches,
          orderLines: counts.order_line_mismatches,
          bills: counts.bill_mismatches,
        },
      };
    },

    async getStaffPerformance({ actor, query = {} }) {
      const targetOutlets = await resolveBrandTargetOutlets({
        actor,
        outletId: query.outletId,
      });

      const outletIds = targetOutlets.map((o) => o.id);
      if (outletIds.length === 0) {
        return [];
      }

      const rows = await dashboardRepo.getStaffPerformance(dbPool, {
        brandId: actor.brandId,
        outletIds,
        range: query.range || 'TODAY',
        from: query.from || null,
        to: query.to || null,
      });

      return rows.map((r) => ({
        userId: r.user_id,
        fullName: r.full_name,
        email: r.email,
        role: r.role,
        isActive: Boolean(r.is_active),
        assignedOutlets: r.assigned_outlet_names || [],
        ordersOpened: r.orders_opened,
        ordersClosed: r.orders_closed,
        activeOpenOrders: r.active_open_orders,
        revenueHandled: Number(r.revenue_handled || 0),
        averageTicketSize:
          r.orders_closed > 0
            ? Number((Number(r.revenue_handled || 0) / r.orders_closed).toFixed(2))
            : 0,
        paymentCount: r.payment_count,
        paymentsCollected: Number(r.payments_collected || 0),
        kotsSubmitted: r.kots_submitted,
        kotsStarted: r.kots_started,
        kotsCompleted: r.kots_completed,
        itemsPrepared: r.items_prepared,
        avgPickupMinutes: r.avg_pickup_minutes !== null ? Number(r.avg_pickup_minutes) : null,
        avgPrepMinutes: r.avg_prep_minutes !== null ? Number(r.avg_prep_minutes) : null,
        onTimeRate: r.on_time_rate !== null ? Number(r.on_time_rate) : null,
        cancellationsCount: r.cancellations_count,
        cancelledQty: r.cancelled_qty,
      }));
    },
  };
}
