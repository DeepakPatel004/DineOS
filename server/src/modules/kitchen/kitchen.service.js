import { withTransaction } from '../../common/db/pool.js';
import { conflict, notFound } from '../../common/errors/AppError.js';
import { toDecimal } from '../../common/money/money.js';

function mapTicket(row) {
  const ageMinutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(row.created_at).getTime()) / 60_000)
  );

  return {
    id: row.id,
    kotNumber: row.kot_number,
    outletId: row.outlet_id,
    outletName: row.outlet_name,
    outletCode: row.outlet_code,
    orderId: row.order_id,
    orderNumber: row.order_number,
    orderType: row.order_type,
    tableNumber: row.table_number || null,
    customerLabel: row.customer_label || null,
    status: row.status,
    stockDeducted: Boolean(row.stock_posted_at),
    createdAt: row.created_at,
    startedAt: row.started_at,
    readyAt: row.ready_at,
    cancelledAt: row.cancelled_at,
    ageMinutes,
    // Strictly zero prices, tax rates, or payment totals returned on Kitchen views.
    lines: (row.lines_json || []).map((l) => ({
      ...l,
      recipeSnapshot: (l.recipeSnapshot || []).map((rs) => ({
        ...rs,
        quantityPerDish: Number(rs.quantityPerDish),
      })),
    })),
    ...(row.status_history_json ? { statusHistory: row.status_history_json } : {}),
  };
}

export function createKitchenService({ kitchenRepo, dbPool }) {
  return {
    async listTickets({ actor, query }) {
      let targetOutletIds = actor.accessibleOutletIds;
      if (query.outletId) {
        if (!actor.accessibleOutletIds.includes(query.outletId)) {
          throw notFound('Outlet not found.');
        }
        targetOutletIds = [query.outletId];
      }

      if (targetOutletIds.length === 0) {
        return [];
      }

      const rows = await kitchenRepo.listTickets(dbPool, {
        outletIds: targetOutletIds,
        status: query.status,
        includeCancelled: query.includeCancelled,
      });

      return rows.map(mapTicket);
    },

    async getTicket({ actor, ticketId }) {
      const row = await kitchenRepo.getTicketDetail(dbPool, ticketId);
      if (!row || !actor.accessibleOutletIds.includes(row.outlet_id)) {
        throw notFound('Kitchen ticket not found.');
      }
      return mapTicket(row);
    },

    async updateTicketStatus({ actor, ticketId, targetStatus }) {
      return withTransaction(dbPool, async (client) => {
        const kot = await kitchenRepo.lockKotById(client, ticketId);
        if (!kot || !actor.accessibleOutletIds.includes(kot.outlet_id)) {
          throw notFound('Kitchen ticket not found.');
        }

        if (targetStatus === 'PREPARING') {
          if (kot.status !== 'NEW') {
            throw conflict(
              'KOT_INVALID_STATE',
              `Cannot transition ticket from ${kot.status} to PREPARING.`
            );
          }

          const activeLinesAndRecipes = await kitchenRepo.findKotActiveRecipeNeeds(client, ticketId);
          if (activeLinesAndRecipes.length === 0) {
            throw conflict(
              'KOT_INVALID_STATE',
              'Cannot start preparing a ticket with no remaining active quantities.'
            );
          }

          // Aggregate ingredient needs per unique ingredient_id using recipe snapshot at submission time
          const neededByIngredient = new Map();
          for (const row of activeLinesAndRecipes) {
            if (!row.ingredient_id) continue;
            const qty = toDecimal(row.quantity_per_unit).times(row.active_qty);
            const existing = neededByIngredient.get(row.ingredient_id);
            if (existing) {
              existing.needed = existing.needed.plus(qty);
            } else {
              neededByIngredient.set(row.ingredient_id, {
                ingredientId: row.ingredient_id,
                ingredientName: row.ingredient_name_snapshot,
                baseUnit: row.base_unit_snapshot,
                needed: qty,
              });
            }
          }

          if (neededByIngredient.size > 0) {
            const sortedIngredientIds = Array.from(neededByIngredient.keys()).sort();
            const balances = await kitchenRepo.lockBalancesInOrder(
              client,
              kot.outlet_id,
              sortedIngredientIds
            );

            const balanceMap = new Map(balances.map((b) => [b.ingredient_id, b]));
            const shortages = [];
            const deductions = [];

            for (const ingId of sortedIngredientIds) {
              const reqInfo = neededByIngredient.get(ingId);
              const balRow = balanceMap.get(ingId);
              const available = toDecimal(balRow ? balRow.balance : 0);

              if (available.lt(reqInfo.needed)) {
                shortages.push({
                  ingredientId: ingId,
                  ingredientName: reqInfo.ingredientName,
                  baseUnit: reqInfo.baseUnit,
                  needed: Number(reqInfo.needed.toFixed(3)),
                  available: Number(available.toFixed(3)),
                });
              } else {
                deductions.push({
                  ingredientId: ingId,
                  quantityDelta: reqInfo.needed.negated().toFixed(3),
                });
              }
            }

            if (shortages.length > 0) {
              const first = shortages[0];
              const msg =
                shortages.length === 1
                  ? `Not enough ${first.ingredientName}: need ${first.needed} ${first.baseUnit}, have ${first.available} ${first.baseUnit}.`
                  : `Insufficient stock for ${shortages.map((s) => s.ingredientName).join(', ')}.`;
              throw conflict('INSUFFICIENT_STOCK', msg, { shortages });
            }

            await kitchenRepo.insertKotConsumptionMovementsBatch(client, {
              outletId: kot.outlet_id,
              kotId: kot.id,
              reason: `Kitchen started preparing ${kot.kot_number}`,
              createdBy: actor.id,
              deductions,
            });
          }

          await kitchenRepo.markKotPreparing(client, {
            kotId: kot.id,
            startedBy: actor.id,
          });
        } else if (targetStatus === 'READY') {
          if (kot.status !== 'PREPARING') {
            throw conflict(
              'KOT_INVALID_STATE',
              `Cannot transition ticket from ${kot.status} to READY.`
            );
          }

          const activeSum = await kitchenRepo.getKotActiveQuantitySum(client, kot.id);
          if (activeSum <= 0) {
            throw conflict(
              'KOT_INVALID_STATE',
              'Cannot mark a KOT with no remaining active quantities as READY.'
            );
          }

          await kitchenRepo.markKotReady(client, {
            kotId: kot.id,
            readyBy: actor.id,
          });

          const orderState = await kitchenRepo.lockOrderAndCheckReadiness(client, kot.order_id);
          if (
            orderState &&
            orderState.order.status === 'ACTIVE' &&
            !orderState.check.has_unsubmitted &&
            !orderState.check.has_unready &&
            orderState.check.has_active_items
          ) {
            await kitchenRepo.markOrderReadyForBilling(client, kot.order_id);
          }
        }

        const updated = await kitchenRepo.getTicketDetail(client, kot.id);
        return mapTicket(updated);
      });
    },
  };
}
