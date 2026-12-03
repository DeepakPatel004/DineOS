import { withTransaction } from '../../common/db/pool.js';
import {
  badRequest,
  conflict,
  notFound,
} from '../../common/errors/AppError.js';
import {
  beginIdempotency,
  completeIdempotency,
  hashRequestPayload,
} from '../../common/idempotency/idempotency.js';
import { roundHalfUp2, toDecimal, toMoneyNumber } from '../../common/money/money.js';
import { resolveEffectiveMenuPricing } from '../../common/money/menuPricing.js';
import { calculateBillAmounts } from '../billing/billing.calculator.js';

function buildShortageMessage(blockingShortages) {
  const first = blockingShortages[0];
  return blockingShortages.length === 1
    ? `Not enough ${first.ingredientName}: need ${first.needed} ${first.baseUnit}, only ${first.available} ${first.baseUnit} free.`
    : `Insufficient ingredient stock for ${blockingShortages.map((s) => s.ingredientName).join(', ')}.`;
}

async function evaluateLockedStockNeeds({
  ordersRepo,
  client,
  outletId,
  neededByIngredient,
  enforceStrict,
}) {
  const stockWarnings = [];
  const blockingShortages = [];
  if (neededByIngredient.size === 0) {
    return { stockWarnings, blockingShortages };
  }

  const stockRows = await ordersRepo.lockIngredientBalancesAndPromised(
    client,
    outletId,
    Array.from(neededByIngredient.keys())
  );
  for (const row of stockRows) {
    const needed = neededByIngredient.get(row.ingredient_id);
    const available = toDecimal(row.balance).minus(toDecimal(row.promised_in_new_kots));
    const remainingAfter = available.minus(needed);
    const threshold = toDecimal(row.low_stock_threshold);

    if (remainingAfter.lt(0)) {
      const shortageEntry = {
        ingredientId: row.ingredient_id,
        ingredientName: row.ingredient_name,
        baseUnit: row.base_unit,
        needed: Number(needed.toFixed(3)),
        available: Number(Math.max(0, Number(available)).toFixed(3)),
        severity: 'INSUFFICIENT_FOR_PREPARING',
      };
      if (enforceStrict) {
        blockingShortages.push(shortageEntry);
      }
      stockWarnings.push(shortageEntry);
    } else if (remainingAfter.lte(threshold)) {
      stockWarnings.push({
        ingredientId: row.ingredient_id,
        ingredientName: row.ingredient_name,
        baseUnit: row.base_unit,
        needed: Number(needed.toFixed(3)),
        available: Number(available.toFixed(3)),
        severity: 'LOW_STOCK_WARNING',
      });
    }
  }

  if (blockingShortages.length > 0) {
    throw conflict('INSUFFICIENT_STOCK', buildShortageMessage(blockingShortages), {
      shortages: blockingShortages,
    });
  }

  return { stockWarnings, blockingShortages };
}

async function assertUnsubmittedOrderStock({
  ordersRepo,
  client,
  outletId,
  orderId,
  extraMenuItemId,
  extraQty,
}) {
  const detail = await ordersRepo.getOrderDetail(client, orderId);
  const qtyByItem = new Map();
  for (const line of detail?.lines || []) {
    const unsubmittedQty = Number(line.quantity) - Number(line.submitted_quantity);
    if (unsubmittedQty > 0) {
      qtyByItem.set(line.menu_item_id, (qtyByItem.get(line.menu_item_id) || 0) + unsubmittedQty);
    }
  }
  if (extraMenuItemId && extraQty > 0) {
    qtyByItem.set(extraMenuItemId, (qtyByItem.get(extraMenuItemId) || 0) + extraQty);
  }

  const itemIds = Array.from(qtyByItem.keys());
  if (itemIds.length === 0) return;

  const recipeRows = await ordersRepo.findRecipeComponentsForItems(client, itemIds);
  const neededByIngredient = new Map();
  for (const r of recipeRows) {
    const portions = qtyByItem.get(r.menu_item_id) || 0;
    if (portions <= 0) continue;
    const prev = neededByIngredient.get(r.ingredient_id) || toDecimal(0);
    neededByIngredient.set(r.ingredient_id, prev.plus(toDecimal(r.quantity_per_unit).times(portions)));
  }

  await evaluateLockedStockNeeds({
    ordersRepo,
    client,
    outletId,
    neededByIngredient,
    enforceStrict: true,
  });
}

function getCurrentIstYear() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(new Date());
}

function mapOrderDetail({ order, lines, kots, cancellations }) {
  let subtotalDec = toDecimal(0);
  let taxDec = toDecimal(0);

  const mappedLines = lines.map((l) => {
    const activeQty = l.quantity - l.cancelled_quantity;
    const pendingToSubmitQty = l.quantity - l.submitted_quantity;
    const unitPrice = toDecimal(l.unit_price_snapshot);
    const taxRate = toDecimal(l.tax_rate_snapshot);
    const lineBase = roundHalfUp2(unitPrice.times(activeQty));
    const lineTax = roundHalfUp2(lineBase.times(taxRate).div(100));
    const lineTotal = roundHalfUp2(lineBase.plus(lineTax));

    subtotalDec = subtotalDec.plus(lineBase);
    taxDec = taxDec.plus(lineTax);

    return {
      id: l.id,
      orderId: l.order_id,
      menuItemId: l.menu_item_id,
      itemNameSnapshot: l.item_name_snapshot,
      unitPriceSnapshot: toMoneyNumber(unitPrice),
      taxRateSnapshot: toMoneyNumber(taxRate),
      quantity: l.quantity,
      submittedQuantity: l.submitted_quantity,
      cancelledQuantity: l.cancelled_quantity,
      pendingToSubmitQuantity: pendingToSubmitQty,
      activeQuantity: activeQty,
      lineBase: toMoneyNumber(lineBase),
      lineTax: toMoneyNumber(lineTax),
      lineTotal: toMoneyNumber(lineTotal),
      kotStage: l.kot_stage,
      unreadyCancellableQty: Number(l.unready_cancellable_qty ?? 0),
      notes: l.notes,
      createdAt: l.created_at,
    };
  });

  const totalDec = roundHalfUp2(subtotalDec.plus(taxDec));

  return {
    id: order.id,
    brandId: order.brand_id,
    outletId: order.outlet_id,
    orderNumber: order.order_number,
    orderType: order.order_type,
    tableId: order.table_id,
    tableNumber: order.table_number || null,
    floorName: order.floor_name || null,
    state: order.status,
    status: order.status,
    guestCount: order.guest_count,
    customerLabel: order.customer_label,
    customerPhone: order.customer_phone,
    discountType: order.discount_type,
    discountValue: order.discount_value !== null ? Number(order.discount_value) : null,
    notes: order.notes,
    serverName: order.server_name || 'Staff',
    openedAt: order.opened_at,
    closedAt: order.closed_at,
    billId: order.bill_id || null,
    billNumber: order.bill_number || null,
    billFrozen: Boolean(order.bill_frozen),
    payableAmount: order.payable_amount !== null && order.payable_amount !== undefined ? Number(order.payable_amount) : null,
    paidAmount: order.paid_amount !== null && order.paid_amount !== undefined ? Number(order.paid_amount) : 0,
    subtotal: toMoneyNumber(subtotalDec),
    taxAmount: toMoneyNumber(taxDec),
    totalAmount: toMoneyNumber(totalDec),
    lines: mappedLines,
    kots: kots.map((k) => ({
      id: k.id,
      kotNumber: k.kot_number,
      status: k.status,
      stockDeducted: Boolean(k.stock_posted_at),
      createdAt: k.created_at,
      startedAt: k.started_at,
      readyAt: k.ready_at,
      cancelledAt: k.cancelled_at,
      lines: k.lines,
    })),
    cancellations: cancellations.map((c) => ({
      id: c.id,
      orderLineId: c.order_line_id,
      kotId: c.kot_id,
      kotLineId: c.kot_line_id,
      cancelledQty: c.cancelled_qty,
      reason: c.reason,
      cancelledByName: c.cancelled_by_name,
      stockReversed: c.stock_reversed,
      createdAt: c.created_at,
    })),
  };
}

export function createOrdersService({ ordersRepo, dbPool, sendStockCheckMode = 'warn' }) {
  async function assertOrderAccess(client, orderId, actor) {
    const orderMeta = await ordersRepo.findOrderOutlet(client, orderId);
    if (!orderMeta || !actor.accessibleOutletIds.includes(orderMeta.outlet_id)) {
      throw notFound('Order not found.');
    }
    return orderMeta;
  }

  async function lockAccessibleOrder(client, orderId, actor) {
    const order = await ordersRepo.lockOrderById(client, orderId);
    if (!order || !actor.accessibleOutletIds.includes(order.outlet_id)) {
      throw notFound('Order not found.');
    }
    return order;
  }

  return {
    async listOrders({ actor, query }) {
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

      const rows = await ordersRepo.listOrders(dbPool, {
        outletIds: targetOutletIds,
        status: query.status,
        orderType: query.orderType,
        activeOnly: query.activeOnly,
      });

      return rows.map((r) => {
        const paidAmount = Number(r.bill_paid_amount || 0);
        let subtotal = Number(r.subtotal || 0);
        let discountAmount = 0;
        let taxAmount = Number(r.tax_amount || 0);
        let payableTotal = Number((subtotal + taxAmount).toFixed(2));

        if (r.bill_payable_amount !== null && r.bill_payable_amount !== undefined) {
          subtotal = Number(r.bill_subtotal ?? subtotal);
          discountAmount = Number(r.bill_discount_amount ?? 0);
          taxAmount = Number(r.bill_tax_amount ?? taxAmount);
          payableTotal = Number(r.bill_payable_amount);
        } else {
          const calc = calculateBillAmounts({
            lines: Array.isArray(r.calc_lines_json) ? r.calc_lines_json : [],
            discountType: r.discount_type,
            discountValue: r.discount_value,
            existingPaidAmount: paidAmount,
          });
          subtotal = calc.subtotalNumber;
          discountAmount = calc.discountAmountNumber;
          taxAmount = calc.taxAmountNumber;
          payableTotal = calc.payableAmountNumber;
        }
        const outstandingBalance = Math.max(0, Number((payableTotal - paidAmount).toFixed(2)));
        return {
          id: r.id,
          outletId: r.outlet_id,
          orderNumber: r.order_number,
          orderType: r.order_type,
          tableId: r.table_id,
          tableNumber: r.table_number,
          floorName: r.floor_name || null,
          state: r.status,
          status: r.status,
          guestCount: r.guest_count,
          customerLabel: r.customer_label,
          customerPhone: r.customer_phone,
          discountType: r.discount_type,
          discountValue: r.discount_value !== null ? Number(r.discount_value) : null,
          notes: r.notes,
          serverName: r.server_name || 'Staff',
          openedAt: r.opened_at,
          closedAt: r.closed_at,
          billFrozen: r.bill_frozen,
          billNumber: r.bill_number,
          itemCount: r.item_count,
          subtotal,
          discountAmount,
          taxAmount,
          totalAmount: payableTotal,
          payableTotal,
          paidAmount,
          outstandingBalance,
        };
      });
    },

    async getOrder({ actor, orderId }) {
      const detail = await ordersRepo.getOrderDetail(dbPool, orderId);
      if (!detail || !actor.accessibleOutletIds.includes(detail.order.outlet_id)) {
        throw notFound('Order not found.');
      }
      return mapOrderDetail(detail);
    },

    async createOrder({ actor, outletId, input }) {
      if (!actor.accessibleOutletIds.includes(outletId)) {
        throw notFound('Outlet not found.');
      }

      return withTransaction(dbPool, async (client) => {
        const outlet = await ordersRepo.findOutletForOrderCreation(client, outletId);
        if (!outlet || !outlet.is_active) {
          throw notFound('Outlet not found.');
        }

        if (input.orderType === 'DINE_IN') {
          if (!input.tableId) {
            throw badRequest('TABLE_REQUIRED', 'Dine-in orders require a tableId.');
          }
          const table = await ordersRepo.findTableInOutlet(client, input.tableId, outletId);
          if (!table || !table.is_active) {
            throw notFound('Table not found in this outlet.');
          }
        } else if (input.tableId) {
          throw badRequest('TABLE_NOT_ALLOWED', 'Takeaway orders must not specify a tableId.');
        }

        const year = getCurrentIstYear();
        const seq = await ordersRepo.nextCounter(client, outletId, 'ORDER', year);
        const orderNumber = `${outlet.code}-ORD-${year}-${String(seq).padStart(6, '0')}`;

        let orderId;
        try {
          orderId = await ordersRepo.insertOrder(client, {
            brandId: outlet.brand_id,
            outletId,
            orderNumber,
            orderType: input.orderType,
            tableId: input.orderType === 'DINE_IN' ? input.tableId : null,
            guestCount: input.guestCount,
            customerLabel: input.customerLabel,
            customerPhone: input.customerPhone,
            notes: input.notes,
            createdBy: actor.id,
          });
        } catch (err) {
          if (err.code === '23505') {
            throw conflict('TABLE_OCCUPIED', 'Table is already occupied by an open order.');
          }
          throw err;
        }

        if (input.items && input.items.length > 0) {
          for (const item of input.items) {
            const menuItem = await ordersRepo.findOrderableMenuItem(
              client,
              outletId,
              item.menuItemId
            );
            if (!menuItem || !menuItem.is_orderable) {
              throw conflict(
                'ITEM_UNAVAILABLE',
                'Menu item is inactive or unavailable in this outlet.'
              );
            }
            if (input.enforceStockCheck === true) {
          await assertUnsubmittedOrderStock({
            ordersRepo,
            client,
            outletId: order.outlet_id,
            orderId,
            extraMenuItemId: menuItem.menu_item_id,
            extraQty: input.quantity,
          });
        }

        const pricing = resolveEffectiveMenuPricing({
              basePrice: menuItem.base_price,
              itemDiscountPercent: menuItem.item_discount_percent,
              itemDiscountScope: menuItem.item_discount_scope,
              categoryDiscountPercent: menuItem.category_discount_percent,
              categoryDiscountScope: menuItem.category_discount_scope,
              outletId,
            });
            await ordersRepo.insertOrderLine(client, {
              orderId,
              outletId,
              menuItemId: menuItem.menu_item_id,
              itemName: menuItem.name,
              unitPrice: pricing.effectivePriceString,
              taxRate: menuItem.tax_rate,
              quantity: item.quantity,
              notes: item.notes,
            });
          }
        }

        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async updateOrder({ actor, orderId, input }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);

        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot modify a ${order.status} order.`);
        }

        if (input.status === 'CANCELLED' && order.status !== 'DRAFT') {
          throw conflict(
            'ORDER_INVALID_STATE',
            'Only DRAFT orders before KOT submission can be cancelled as a whole.'
          );
        }

        await ordersRepo.updateOrderFields(client, orderId, input);
        if (input.status === 'CANCELLED') {
          await ordersRepo.writeAuditLog(client, {
            brandId: order.brand_id,
            outletId: order.outlet_id,
            actorUserId: actor.id,
            action: 'ORDER_CANCELLED',
            entityType: 'orders',
            entityId: orderId,
            metadata: {
              orderNumber: order.order_number,
              orderType: order.order_type,
            },
          });
        }
        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async addItem({ actor, orderId, input }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);

        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot add items to a ${order.status} order.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot add items after payment has started.');
        }

        const menuItem = await ordersRepo.findOrderableMenuItem(
          client,
          order.outlet_id,
          input.menuItemId
        );
        if (!menuItem || !menuItem.is_orderable) {
          throw conflict(
            'ITEM_UNAVAILABLE',
            'Menu item is inactive or not available in this outlet.'
          );
        }

        if (input.enforceStockCheck === true) {
          await assertUnsubmittedOrderStock({
            ordersRepo,
            client,
            outletId: order.outlet_id,
            orderId,
            extraMenuItemId: menuItem.menu_item_id,
            extraQty: input.quantity,
          });
        }

        const pricing = resolveEffectiveMenuPricing({
          basePrice: menuItem.base_price,
          itemDiscountPercent: menuItem.item_discount_percent,
          itemDiscountScope: menuItem.item_discount_scope,
          categoryDiscountPercent: menuItem.category_discount_percent,
          categoryDiscountScope: menuItem.category_discount_scope,
          outletId: order.outlet_id,
        });

        await ordersRepo.insertOrderLine(client, {
          orderId,
          outletId: order.outlet_id,
          menuItemId: menuItem.menu_item_id,
          itemName: menuItem.name,
          unitPrice: pricing.effectivePriceString,
          taxRate: menuItem.tax_rate,
          quantity: input.quantity,
          notes: input.notes,
        });

        if (order.status === 'READY_FOR_BILLING') {
          await ordersRepo.deleteUnfrozenBill(client, orderId);
          await ordersRepo.updateOrderFields(client, orderId, { status: 'ACTIVE' });
        }

        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async updateItem({ actor, orderId, lineId, input }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot modify items on a ${order.status} order.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot modify items after payment has started.');
        }

        const line = await ordersRepo.lockOrderLineById(client, orderId, lineId);
        if (!line) {
          throw notFound('Order line not found.');
        }

        if (input.quantity !== undefined && input.quantity < line.submitted_quantity) {
          throw conflict(
            'ORDER_INVALID_STATE',
            'Cannot reduce quantity below already-submitted quantity; cancel submitted items instead.'
          );
        }

        if (
          input.notes !== undefined &&
          line.submitted_quantity > 0 &&
          input.notes !== (line.notes || '')
        ) {
          throw conflict(
            'ORDER_INVALID_STATE',
            'Notes on an already-submitted line cannot be mutated retroactively.'
          );
        }

        if (input.quantity !== undefined && input.quantity > line.quantity) {
          if (line.submitted_quantity > 0) {
            throw conflict(
              'ORDER_INVALID_STATE',
              'Add a new line item for additional portions so previously sent KOT snapshots and prices stay locked.'
            );
          }
          const menuItem = await ordersRepo.findOrderableMenuItem(
            client,
            order.outlet_id,
            line.menu_item_id
          );
          if (!menuItem || !menuItem.is_orderable) {
            throw conflict(
              'ITEM_UNAVAILABLE',
              'Menu item is inactive or not available in this outlet.'
            );
          }
          if (input.enforceStockCheck === true) {
            await assertUnsubmittedOrderStock({
              ordersRepo,
              client,
              outletId: order.outlet_id,
              orderId,
              extraMenuItemId: line.menu_item_id,
              extraQty: input.quantity - line.quantity,
            });
          }
        }

        await ordersRepo.updateOrderLine(client, lineId, input);

        if (
          input.quantity !== undefined &&
          input.quantity > line.quantity &&
          order.status === 'READY_FOR_BILLING'
        ) {
          await ordersRepo.deleteUnfrozenBill(client, orderId);
          await ordersRepo.updateOrderFields(client, orderId, { status: 'ACTIVE' });
        } else if (
          input.quantity !== undefined &&
          input.quantity < line.quantity &&
          order.status === 'ACTIVE'
        ) {
          const readiness = await ordersRepo.checkOrderReadyForBilling(client, orderId);
          if (!readiness.has_unsubmitted && !readiness.has_unready && readiness.has_active_items) {
            await ordersRepo.updateOrderFields(client, orderId, { status: 'READY_FOR_BILLING' });
          }
        }

        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async removeDraftItem({ actor, orderId, lineId }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot remove items from a ${order.status} order.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot remove items after payment has started.');
        }

        const line = await ordersRepo.lockOrderLineById(client, orderId, lineId);
        if (!line) {
          throw notFound('Order line not found.');
        }

        if (line.submitted_quantity > 0) {
          throw conflict(
            'ORDER_INVALID_STATE',
            'Submitted order lines cannot be deleted; cancel submitted quantities instead.'
          );
        }

        await ordersRepo.deleteOrderLine(client, lineId);
        if (order.status === 'ACTIVE') {
          const readiness = await ordersRepo.checkOrderReadyForBilling(client, orderId);
          if (!readiness.has_unsubmitted && !readiness.has_unready && readiness.has_active_items) {
            await ordersRepo.updateOrderFields(client, orderId, { status: 'READY_FOR_BILLING' });
          }
        }
        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async clearDraftItems({ actor, orderId }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot clear items from a ${order.status} order.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot modify items after payment has started.');
        }

        await ordersRepo.clearDraftOrderLines(client, orderId);
        if (order.status === 'ACTIVE') {
          const readiness = await ordersRepo.checkOrderReadyForBilling(client, orderId);
          if (!readiness.has_unsubmitted && !readiness.has_unready && readiness.has_active_items) {
            await ordersRepo.updateOrderFields(client, orderId, { status: 'READY_FOR_BILLING' });
          }
        }
        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async sendToKitchen({ actor, orderId, idempotencyKey, bodyPayload = {} }) {
      if (!idempotencyKey) {
        throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required.');
      }

      return withTransaction(dbPool, async (client) => {
        const orderMeta = await assertOrderAccess(client, orderId, actor);

        const requestHash = hashRequestPayload({
          action: 'SEND_TO_KITCHEN',
          orderId,
          payload: bodyPayload,
        });

        const idem = await beginIdempotency(client, {
          outletId: orderMeta.outlet_id,
          scope: 'SEND_TO_KITCHEN',
          key: idempotencyKey,
          requestHash,
        });

        if (idem.replay) {
          return {
            statusCode: idem.status,
            data: idem.body,
            replayed: true,
          };
        }

        const order = await ordersRepo.lockOrderById(client, orderId);
        if (!order) {
          throw notFound('Order not found.');
        }
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot send a ${order.status} order to kitchen.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot send items to kitchen after payment starts.');
        }

        const lines = await ordersRepo.lockOrderLines(client, orderId);
        const unsubmitted = lines
          .map((line) => ({
            line,
            qtyToSubmit: line.quantity - line.submitted_quantity,
          }))
          .filter((entry) => entry.qtyToSubmit > 0);

        if (unsubmitted.length === 0) {
          throw badRequest('EMPTY_ORDER', 'No unsubmitted items to send to kitchen.');
        }

        // Gather current recipe components for unsubmitted items & verify all items remain orderable
        const itemIds = [...new Set(unsubmitted.map((u) => u.line.menu_item_id))];
        const orderableRows = await ordersRepo.findOrderableMenuItemsByIds(
          client,
          order.outlet_id,
          itemIds
        );
        const orderableById = new Map(orderableRows.map((row) => [row.menu_item_id, row]));
        for (const { line } of unsubmitted) {
          const itemCheck = orderableById.get(line.menu_item_id);
          if (!itemCheck || !itemCheck.is_orderable) {
            throw conflict(
              'ITEM_UNAVAILABLE',
              `${line.item_name_snapshot} is no longer available in this outlet. Remove it from the draft before sending to kitchen.`
            );
          }
        }
        const recipeRows = await ordersRepo.findRecipeComponentsForItems(client, itemIds);
        const recipesByItem = new Map();
        const neededByIngredient = new Map();

        for (const r of recipeRows) {
          if (!recipesByItem.has(r.menu_item_id)) {
            recipesByItem.set(r.menu_item_id, []);
          }
          recipesByItem.get(r.menu_item_id).push(r);
        }

        for (const { line, qtyToSubmit } of unsubmitted) {
          const comps = recipesByItem.get(line.menu_item_id) || [];
          for (const comp of comps) {
            const needed = toDecimal(comp.quantity_per_unit).times(qtyToSubmit);
            const prev = neededByIngredient.get(comp.ingredient_id) || toDecimal(0);
            neededByIngredient.set(comp.ingredient_id, prev.plus(needed));
          }
        }

        // Isolated Send-to-Kitchen locked stock check policy (PDF C.5 Reading A + strict concurrency lock guard)
        const enforceStrictStockCheck =
          sendStockCheckMode === 'block_below_zero' || bodyPayload?.enforceStockCheck === true;
        const { stockWarnings } = await evaluateLockedStockNeeds({
          ordersRepo,
          client,
          outletId: order.outlet_id,
          neededByIngredient,
          enforceStrict: enforceStrictStockCheck,
        });

        const year = getCurrentIstYear();
        const kotSeq = await ordersRepo.nextCounter(client, order.outlet_id, 'KOT', year);
        const kotNumber = `${order.outlet_code}-KOT-${year}-${String(kotSeq).padStart(6, '0')}`;

        const kot = await ordersRepo.insertKot(client, {
          outletId: order.outlet_id,
          orderId,
          kotNumber,
          createdBy: actor.id,
        });

        const insertedKotLines = await ordersRepo.insertKotLinesBatch(client, {
          kotId: kot.id,
          outletId: order.outlet_id,
          orderId,
          items: unsubmitted.map(({ line, qtyToSubmit }) => ({
            orderLineId: line.id,
            menuItemId: line.menu_item_id,
            itemName: line.item_name_snapshot,
            quantity: qtyToSubmit,
            notes: line.notes,
          })),
        });

        const snapshotsBatch = [];
        for (const kl of insertedKotLines) {
          const comps = recipesByItem.get(kl.menu_item_id) || [];
          for (const comp of comps) {
            snapshotsBatch.push({
              kotLineId: kl.id,
              ingredientId: comp.ingredient_id,
              ingredientName: comp.ingredient_name,
              baseUnit: comp.base_unit,
              quantityPerUnit: comp.quantity_per_unit,
            });
          }
        }

        await ordersRepo.insertKotRecipeSnapshotsBatch(client, {
          kotId: kot.id,
          outletId: order.outlet_id,
          snapshots: snapshotsBatch,
        });

        await ordersRepo.incrementOrderLinesSubmittedBatch(
          client,
          unsubmitted.map(({ line, qtyToSubmit }) => ({
            orderLineId: line.id,
            delta: qtyToSubmit,
          }))
        );

        if (order.status === 'DRAFT' || order.status === 'READY_FOR_BILLING') {
          if (order.status === 'READY_FOR_BILLING') {
            await ordersRepo.deleteUnfrozenBill(client, orderId);
          }
          await ordersRepo.updateOrderFields(client, orderId, { status: 'ACTIVE' });
        }

        const detail = await ordersRepo.getOrderDetail(client, orderId);
        const mappedOrder = mapOrderDetail(detail);
        const createdKot = mappedOrder.kots.find((k) => k.id === kot.id);

        const responseBody = {
          kot: createdKot,
          order: mappedOrder,
          stockWarnings,
        };

        await completeIdempotency(client, {
          recordId: idem.recordId,
          responseStatus: 201,
          responseBody,
        });

        return {
          statusCode: 201,
          data: responseBody,
          replayed: false,
        };
      });
    },

    async cancelSubmittedItem({ actor, orderId, lineId, input }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot cancel items on a ${order.status} order.`);
        }
        if (order.bill_frozen) {
          throw conflict('BILL_FROZEN', 'Cannot cancel items once payment has started.');
        }

        const line = await ordersRepo.lockOrderLineById(client, orderId, lineId);
        if (!line) {
          throw notFound('Order line not found.');
        }

        const cancellableKotLines = await ordersRepo.findCancellableKotLines(
          client,
          orderId,
          lineId,
          input.kotLineId || null
        );

        const totalCancellable = cancellableKotLines.reduce((sum, r) => sum + r.active_qty, 0);
        if (totalCancellable < input.quantity) {
          throw conflict(
            'CANNOT_CANCEL_ITEM',
            totalCancellable === 0
              ? 'No unprepared or preparing submitted quantity remains to cancel.'
              : `Only ${totalCancellable} unit(s) can be cancelled before Ready.`
          );
        }

        let remainingToCancel = input.quantity;
        const touchedKotIds = new Set();

        for (const kl of cancellableKotLines) {
          if (remainingToCancel <= 0) break;
          const take = Math.min(remainingToCancel, kl.active_qty);
          remainingToCancel -= take;
          touchedKotIds.add(kl.kot_id);

          const needsReversal = kl.kot_status === 'PREPARING' && kl.stock_posted_at !== null;

          await ordersRepo.incrementKotLineCancelled(client, kl.kot_line_id, take);
          const cancellationId = await ordersRepo.insertOrderLineCancellation(client, {
            outletId: order.outlet_id,
            orderId,
            orderLineId: lineId,
            kotId: kl.kot_id,
            kotLineId: kl.kot_line_id,
            cancelledQty: take,
            reason: input.reason,
            cancelledBy: actor.id,
            stockReversed: needsReversal,
          });

          if (needsReversal) {
            const snapshots = await ordersRepo.findKotLineRecipeSnapshots(client, kl.kot_line_id);
            if (snapshots.length > 0) {
              // Lock balances in deterministic ingredient order before writing reversals
              await ordersRepo.lockIngredientBalancesAndPromised(
                client,
                order.outlet_id,
                snapshots.map((s) => s.ingredient_id)
              );

              for (const snap of snapshots) {
                const reversalQty = toDecimal(snap.quantity_per_unit).times(take).toFixed(3);
                await ordersRepo.insertCancelReversalMovement(client, {
                  outletId: order.outlet_id,
                  ingredientId: snap.ingredient_id,
                  quantityDelta: reversalQty,
                  reason: `Cancelled ${take}x ${line.item_name_snapshot}: ${input.reason}`,
                  cancellationId,
                  createdBy: actor.id,
                });
              }
            }
          }
        }

        await ordersRepo.incrementOrderLineCancelled(client, lineId, input.quantity);

        let reversedAny = false;
        for (const kotId of touchedKotIds) {
          const activeRemaining = await ordersRepo.getKotActiveRemaining(client, kotId);
          if (activeRemaining === 0) {
            await ordersRepo.markKotCancelled(client, kotId);
          }
        }
        reversedAny = cancellableKotLines.some((kl) => kl.kot_status === 'PREPARING' && kl.stock_posted_at !== null);

        await ordersRepo.writeAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          action: 'ITEM_CANCELLED',
          entityType: 'order_line',
          entityId: lineId,
          metadata: {
            orderId,
            orderNumber: order.order_number,
            itemName: line.item_name_snapshot,
            quantity: input.quantity,
            reason: input.reason,
            stockReversed: reversedAny,
          },
        });

        // Reconcile READY_FOR_BILLING / ACTIVE after cancellation
        const readiness = await ordersRepo.checkOrderReadyForBilling(client, orderId);
        if (order.status === 'ACTIVE') {
          if (!readiness.has_unsubmitted && !readiness.has_unready && readiness.has_active_items) {
            await ordersRepo.updateOrderFields(client, orderId, { status: 'READY_FOR_BILLING' });
          } else if (!readiness.has_active_items) {
            await ordersRepo.deleteUnfrozenBill(client, orderId);
          }
        } else if (order.status === 'READY_FOR_BILLING') {
          await ordersRepo.deleteUnfrozenBill(client, orderId);
          if (!readiness.has_active_items || readiness.has_unready || readiness.has_unsubmitted) {
            await ordersRepo.updateOrderFields(client, orderId, { status: 'ACTIVE' });
          }
        }

        const detail = await ordersRepo.getOrderDetail(client, orderId);
        return mapOrderDetail(detail);
      });
    },

    async getOrderHistory({ actor, orderId }) {
      await assertOrderAccess(dbPool, orderId, actor);
      const history = await ordersRepo.getOrderHistory(dbPool, orderId);
      return {
        orderId,
        kotStatusHistory: history.kotStatusHistory.map((h) => ({
          id: h.id,
          kotId: h.kot_id,
          kotNumber: h.kot_number,
          fromStatus: h.from_status,
          toStatus: h.to_status,
          changedByName: h.changed_by_name || 'System',
          changedAt: h.changed_at,
        })),
        cancellations: history.cancellations.map((c) => ({
          id: c.id,
          orderLineId: c.order_line_id,
          itemName: c.item_name_snapshot,
          cancelledQty: c.cancelled_qty,
          reason: c.reason,
          stockReversed: c.stock_reversed,
          cancelledByName: c.cancelled_by_name,
          createdAt: c.created_at,
        })),
        payments: history.payments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: Number(p.amount),
          reference: p.reference,
          recordedByName: p.recorded_by_name,
          createdAt: p.created_at,
        })),
      };
    },

    async cancelEmptyOrder({ actor, orderId }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Order is already ${order.status.toLowerCase()}.`);
        }

        const hasPayments = order.bill_frozen || (await ordersRepo.hasOrderPayments(client, orderId));
        if (hasPayments) {
          throw conflict('BILL_FROZEN', 'Cannot delete an order after payment has started.');
        }

        const lines = await ordersRepo.lockOrderLines(client, orderId);
        const activeItemsRemaining = lines.some((l) => l.quantity - l.cancelled_quantity > 0);
        if (activeItemsRemaining) {
          throw conflict(
            'ORDER_HAS_ACTIVE_ITEMS',
            'Remove all draft items or cancel submitted food before deleting this order.'
          );
        }

        await ordersRepo.deleteUnfrozenBill(client, orderId);
        await ordersRepo.cancelEmptyOrderStatus(client, orderId);
        await ordersRepo.writeAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          action: 'ORDER_CANCELLED',
          entityType: 'orders',
          entityId: orderId,
          metadata: {
            orderNumber: order.order_number,
            orderType: order.order_type,
          },
        });

        return {
          id: orderId,
          orderNumber: order.order_number,
          orderType: order.order_type,
          status: 'CANCELLED',
        };
      });
    },
  };
}
