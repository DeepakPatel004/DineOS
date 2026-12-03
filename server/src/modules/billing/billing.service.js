import { withTransaction } from '../../common/db/pool.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
} from '../../common/errors/AppError.js';
import {
  beginIdempotency,
  completeIdempotency,
  hashRequestPayload,
} from '../../common/idempotency/idempotency.js';
import { roundHalfUp2, toDecimal, toMoneyNumber, toMoneyString } from '../../common/money/money.js';
import { calculateBillAmounts, normalizeDiscountType } from './billing.calculator.js';

function getCurrentIstYear() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
  }).format(new Date());
}

function formatBillResponse({ order, bill, billLines, payments, calcPreview = null }) {
  if (!bill) {
    return {
      persisted: false,
      id: null,
      orderId: order.id,
      orderNumber: order.order_number,
      orderType: order.order_type,
      orderStatus: order.status,
      outletId: order.outlet_id,
      tableId: order.table_id,
      tableNumber: order.table_number || null,
      billNumber: null,
      isFrozen: false,
      discountType: calcPreview.discountType,
      discountValue: calcPreview.discountValueNumber,
      subtotal: calcPreview.subtotalNumber,
      discountAmount: calcPreview.discountAmountNumber,
      taxableAmount: calcPreview.taxableAmountNumber,
      taxAmount: calcPreview.taxAmountNumber,
      payableAmount: calcPreview.payableAmountNumber,
      paidAmount: 0,
      outstandingBalance: calcPreview.payableAmountNumber,
      lines: calcPreview.lines.map((l) => ({
        id: null,
        orderLineId: l.orderLineId,
        name: l.itemNameSnapshot,
        chargeableQty: l.chargeableQuantity,
        unitPrice: l.unitPriceNumber,
        taxRate: l.taxRateNumber,
        lineBase: l.lineBaseNumber,
        discountShare: l.discountShareNumber,
        netBase: l.netBaseNumber,
        taxAmount: l.taxAmountNumber,
        lineTotal: l.lineTotalNumber,
      })),
      payments: [],
      createdAt: null,
      updatedAt: null,
    };
  }

  const payable = toMoneyNumber(bill.payable_amount);
  const paid = toMoneyNumber(bill.paid_amount);
  const outstanding = toMoneyNumber(Math.max(0, Number(bill.payable_amount) - Number(bill.paid_amount)));

  return {
    persisted: true,
    id: bill.id,
    orderId: bill.order_id,
    orderNumber: order.order_number,
    orderType: order.order_type,
    orderStatus: order.status,
    outletId: bill.outlet_id,
    tableId: order.table_id,
    tableNumber: order.table_number || null,
    billNumber: bill.bill_number,
    isFrozen: Boolean(bill.is_frozen),
    discountType: bill.discount_type,
    discountValue: bill.discount_value !== null ? Number(bill.discount_value) : null,
    subtotal: Number(bill.subtotal),
    discountAmount: Number(bill.discount_amount),
    taxableAmount: Number(bill.taxable_amount),
    taxAmount: Number(bill.tax_amount),
    payableAmount: payable,
    paidAmount: paid,
    outstandingBalance: outstanding,
    lines: billLines.map((l) => ({
      id: l.id,
      orderLineId: l.order_line_id,
      name: l.item_name_snapshot,
      chargeableQty: l.chargeable_quantity,
      unitPrice: Number(l.unit_price_snapshot),
      taxRate: Number(l.tax_rate_snapshot),
      lineBase: Number(l.line_base),
      discountShare: Number(l.discount_share),
      netBase: Number(l.net_base),
      taxAmount: Number(l.tax_amount),
      lineTotal: Number(l.line_total),
    })),
    payments: payments.map(formatPayment),
    createdAt: bill.created_at,
    updatedAt: bill.updated_at,
  };
}

function formatPayment(p) {
  return {
    id: p.id,
    outletId: p.outlet_id,
    billId: p.bill_id,
    billNumber: p.bill_number || undefined,
    orderId: p.order_id,
    orderNumber: p.order_number || undefined,
    orderType: p.order_type || undefined,
    tableNumber: p.table_number || undefined,
    method: p.method,
    amount: Number(p.amount),
    reference: p.reference,
    gatewayProvider: p.gateway_provider || 'MANUAL',
    gatewayOrderId: p.gateway_order_id || null,
    gatewayPaymentId: p.gateway_payment_id || null,
    recordedBy: p.recorded_by,
    recordedByName: p.recorded_by_name || 'Staff',
    createdAt: p.created_at,
  };
}

export function createBillingService({ billingRepo, dbPool, razorpayClient }) {
  async function lockAccessibleOrder(client, orderId, actor) {
    const order = await billingRepo.lockOrderWithOutlet(client, orderId);
    if (!order || !actor.accessibleOutletIds.includes(order.outlet_id)) {
      throw notFound('Order not found.');
    }
    return order;
  }

  async function syncOrCreateBill(client, { order, actorId, allowFrozenReturn = true }) {
    const existingBill = await billingRepo.lockBillByOrderId(client, order.id);

    if (existingBill && existingBill.is_frozen) {
      if (!allowFrozenReturn) {
        throw conflict('BILL_FROZEN', 'Frozen bill cannot be modified once payment has started.');
      }
      return { bill: existingBill, created: false };
    }

    const orderLines = await billingRepo.findOrderLines(client, order.id);
    const hasUnsubmitted = orderLines.some((l) => l.quantity > l.submitted_quantity);
    if (hasUnsubmitted) {
      throw conflict('UNSUBMITTED_ITEMS', 'Send all draft items to kitchen before generating the bill.');
    }

    const calc = calculateBillAmounts({
      lines: orderLines,
      discountType: order.discount_type,
      discountValue: order.discount_value,
      existingPaidAmount: existingBill ? existingBill.paid_amount : 0,
    });

    if (calc.lines.length === 0) {
      throw conflict('EMPTY_ORDER', 'Cannot generate a bill with zero chargeable items.');
    }

    let persistedBill;
    let created = false;
    if (existingBill) {
      persistedBill = await billingRepo.updateUnfrozenBill(client, {
        billId: existingBill.id,
        discountType: calc.discountType,
        discountValue: calc.discountValue,
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        taxAmount: calc.taxAmount,
        payableAmount: calc.payableAmount,
      });
      await billingRepo.deleteBillLines(client, existingBill.id);
      await billingRepo.insertBillLinesBatch(client, {
        billId: existingBill.id,
        outletId: order.outlet_id,
        lines: calc.lines,
      });
    } else {
      const year = getCurrentIstYear();
      const seq = await billingRepo.nextBillCounter(client, order.outlet_id, year);
      const billNumber = `${order.outlet_code}-BILL-${year}-${String(seq).padStart(6, '0')}`;

      persistedBill = await billingRepo.insertBill(client, {
        outletId: order.outlet_id,
        orderId: order.id,
        billNumber,
        discountType: calc.discountType,
        discountValue: calc.discountValue,
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        taxAmount: calc.taxAmount,
        payableAmount: calc.payableAmount,
        createdBy: actorId,
      });
      await billingRepo.insertBillLinesBatch(client, {
        billId: persistedBill.id,
        outletId: order.outlet_id,
        lines: calc.lines,
      });
      created = true;
    }

    if (order.status === 'ACTIVE') {
      await billingRepo.updateOrderStatus(client, order.id, 'READY_FOR_BILLING');
    }

    return { bill: persistedBill, created };
  }

  return {
    async getBill({ actor, orderId }) {
      const bundle = await billingRepo.getBillBundleByOrderId(dbPool, orderId);
      if (!bundle || !actor.accessibleOutletIds.includes(bundle.order.outlet_id)) {
        throw notFound('Order not found.');
      }
      if (bundle.bill) {
        return formatBillResponse(bundle);
      }

      const orderLines = await billingRepo.findOrderLines(dbPool, orderId);
      const calcPreview = calculateBillAmounts({
        lines: orderLines,
        discountType: bundle.order.discount_type,
        discountValue: bundle.order.discount_value,
        existingPaidAmount: 0,
      });
      return formatBillResponse({ ...bundle, calcPreview });
    },

    async generateBill({ actor, orderId, input = {} }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot generate bill for a ${order.status} order.`);
        }
        if (order.status === 'DRAFT') {
          throw conflict('ORDER_INVALID_STATE', 'Submit items to kitchen before generating the bill.');
        }

        if (input.discountType !== undefined) {
          if (actor.role !== 'BRAND_ADMIN' && actor.role !== 'SUPER_ADMIN') {
            throw forbidden('Only Brand Admin can apply or modify order discounts.');
          }
          const existingBill = await billingRepo.lockBillByOrderId(client, orderId);
          if (existingBill && existingBill.is_frozen) {
            throw conflict('BILL_FROZEN', 'Frozen bill cannot be regenerated once payment has started.');
          }
          const normalizedType = normalizeDiscountType(input.discountType);
          const discountVal =
            normalizedType === null ? null : toMoneyString(input.discountValue ?? 0);
          if (normalizedType === 'PERCENTAGE' && Number(discountVal) > 100) {
            throw badRequest('VALIDATION_ERROR', 'Percentage discount cannot exceed 100%.');
          }
          await billingRepo.updateOrderDiscount(client, orderId, normalizedType, discountVal);
          order.discount_type = normalizedType;
          order.discount_value = discountVal;
          await billingRepo.insertAuditLog(client, {
            brandId: order.brand_id,
            outletId: order.outlet_id,
            actorUserId: actor.id,
            actorName: actor.fullName,
            actionType: 'DISCOUNT_UPDATED',
            entityType: 'ORDER',
            entityId: orderId,
            description:
              normalizedType === null
                ? `Removed discount from order ${order.order_number}`
                : `Applied ${normalizedType} discount (${discountVal}) to order ${order.order_number}`,
            metadata: { orderNumber: order.order_number, discountType: normalizedType, discountValue: discountVal },
          });
        }

        const { bill, created } = await syncOrCreateBill(client, {
          order,
          actorId: actor.id,
          allowFrozenReturn: false,
        });

        if (created) {
          await billingRepo.insertAuditLog(client, {
            brandId: order.brand_id,
            outletId: order.outlet_id,
            actorUserId: actor.id,
            actorName: actor.fullName,
            actionType: 'BILL_GENERATED',
            entityType: 'BILL',
            entityId: bill.id,
            description: `Generated bill ${bill.bill_number} for order ${order.order_number} (₹${bill.payable_amount})`,
            metadata: { orderId, billNumber: bill.bill_number, payableAmount: bill.payable_amount },
          });
        }

        const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
        return formatBillResponse(bundle);
      });
    },

    async applyDiscount({ actor, orderId, input }) {
      const normalizedType = normalizeDiscountType(input.discountType);
      const numericValue =
        normalizedType === null ? null : roundHalfUp2(input.discountValue ?? 0);

      if (normalizedType !== null && numericValue.lt(0)) {
        throw badRequest('VALIDATION_ERROR', 'Discount cannot be negative.');
      }
      if (normalizedType === 'PERCENTAGE' && numericValue.gt(100)) {
        throw badRequest('VALIDATION_ERROR', 'Percentage discount cannot exceed 100%.');
      }

      const discountValueStr = numericValue !== null ? toMoneyString(numericValue) : null;

      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot apply discount on a ${order.status} order.`);
        }

        const existingBill = await billingRepo.lockBillByOrderId(client, orderId);
        if (existingBill && existingBill.is_frozen) {
          throw conflict('BILL_FROZEN', 'Discount cannot be modified once payment has started.');
        }

        await billingRepo.updateOrderDiscount(client, orderId, normalizedType, discountValueStr);
        order.discount_type = normalizedType;
        order.discount_value = discountValueStr;

        if (existingBill) {
          const orderLines = await billingRepo.findOrderLines(client, orderId);
          const calc = calculateBillAmounts({
            lines: orderLines,
            discountType: normalizedType,
            discountValue: discountValueStr,
            existingPaidAmount: existingBill.paid_amount,
          });
          if (calc.lines.length > 0) {
            await billingRepo.updateUnfrozenBill(client, {
              billId: existingBill.id,
              discountType: calc.discountType,
              discountValue: calc.discountValue,
              subtotal: calc.subtotal,
              discountAmount: calc.discountAmount,
              taxableAmount: calc.taxableAmount,
              taxAmount: calc.taxAmount,
              payableAmount: calc.payableAmount,
            });
            await billingRepo.deleteBillLines(client, existingBill.id);
            await billingRepo.insertBillLinesBatch(client, {
              billId: existingBill.id,
              outletId: order.outlet_id,
              lines: calc.lines,
            });
          }
        }

        await billingRepo.insertAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actionType: 'DISCOUNT_UPDATED',
          entityType: 'ORDER',
          entityId: orderId,
          description: normalizedType
            ? `Applied ${normalizedType} discount (${discountValueStr}) to order ${order.order_number}`
            : `Removed order discount on ${order.order_number}`,
          metadata: { discountType: normalizedType, discountValue: discountValueStr },
        });

        const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
        if (bundle.bill) {
          return formatBillResponse(bundle);
        }
        const orderLines = await billingRepo.findOrderLines(client, orderId);
        const calcPreview = calculateBillAmounts({
          lines: orderLines,
          discountType: normalizedType,
          discountValue: discountValueStr,
          existingPaidAmount: 0,
        });
        return formatBillResponse({ ...bundle, calcPreview });
      });
    },

    async recordManualPayment({ actor, orderId, input, idempotencyKey }) {
      const amountDec = roundHalfUp2(input.amount);
      if (amountDec.lte(0)) {
        throw badRequest('VALIDATION_ERROR', 'Payment amount must be greater than zero.');
      }

      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot record payment for a ${order.status} order.`);
        }
        if (order.status === 'DRAFT') {
          throw conflict('ORDER_INVALID_STATE', 'Submit items to kitchen before recording payment.');
        }

        let idem = null;
        if (idempotencyKey) {
          idem = await beginIdempotency(client, {
            outletId: order.outlet_id,
            scope: 'PAYMENT',
            key: idempotencyKey,
            requestHash: hashRequestPayload({
              orderId,
              method: input.method,
              amount: toMoneyString(amountDec),
              reference: input.reference || null,
            }),
          });
          if (idem.replay) {
            return { statusCode: idem.status, data: idem.body, replayed: true };
          }
        }

        const { bill } = await syncOrCreateBill(client, {
          order,
          actorId: actor.id,
          allowFrozenReturn: true,
        });

        const payment = await billingRepo.insertPayment(client, {
          outletId: order.outlet_id,
          billId: bill.id,
          orderId,
          method: input.method,
          amount: toMoneyString(amountDec),
          reference: input.reference || null,
          recordedBy: actor.id,
          gatewayProvider: 'MANUAL',
        });

        await billingRepo.insertAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actionType: 'PAYMENT_RECORDED',
          entityType: 'PAYMENT',
          entityId: payment.id,
          description: `Recorded ${input.method} payment of ₹${toMoneyString(amountDec)} on ${bill.bill_number}`,
          metadata: { orderId, billId: bill.id, method: input.method, amount: toMoneyString(amountDec) },
        });

        const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
        const formattedBill = formatBillResponse(bundle);
        const formattedPayment = formattedBill.payments.find((p) => p.id === payment.id);

        const responseBody = {
          payment: formattedPayment,
          bill: formattedBill,
        };

        if (idem) {
          await completeIdempotency(client, {
            recordId: idem.recordId,
            responseStatus: 201,
            responseBody,
          });
        }

        return { statusCode: 201, data: responseBody, replayed: false };
      });
    },

    async createRazorpayOrder({ actor, orderId, input = {} }) {
      if (!razorpayClient || !razorpayClient.isConfigured()) {
        throw conflict(
          'PAYMENT_GATEWAY_UNCONFIGURED',
          'Razorpay test keys are not configured on the server.'
        );
      }

      // First prepare bill & determine validated amount inside a transaction before calling external gateway
      const prepared = await withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot collect payment for a ${order.status} order.`);
        }
        if (order.status === 'DRAFT') {
          throw conflict('ORDER_INVALID_STATE', 'Submit items to kitchen before initiating payment.');
        }

        const { bill } = await syncOrCreateBill(client, {
          order,
          actorId: actor.id,
          allowFrozenReturn: true,
        });

        const payableDec = toDecimal(bill.payable_amount);
        const paidDec = toDecimal(bill.paid_amount);
        const outstandingDec = roundHalfUp2(payableDec.minus(paidDec));

        if (outstandingDec.lte(0)) {
          throw conflict('BILL_ALREADY_SETTLED', 'Bill is already settled in full.');
        }

        const targetAmountDec =
          input.amount !== undefined ? roundHalfUp2(input.amount) : outstandingDec;

        if (targetAmountDec.lte(0)) {
          throw badRequest('VALIDATION_ERROR', 'Payment amount must be greater than zero.');
        }
        if (targetAmountDec.gt(outstandingDec)) {
          throw conflict(
            'OVERPAYMENT',
            `Payment of ${toMoneyString(targetAmountDec)} exceeds remaining balance of ${toMoneyString(outstandingDec)}.`
          );
        }

        return {
          order,
          bill,
          amountDec: targetAmountDec,
          amountPaise: targetAmountDec.times(100).round().toNumber(),
        };
      });

      const gwOrder = await razorpayClient.createOrder({
        amountPaise: prepared.amountPaise,
        currency: 'INR',
        receipt: prepared.bill.bill_number,
        notes: {
          orderId: prepared.order.id,
          orderNumber: prepared.order.order_number,
          billId: prepared.bill.id,
          outletId: prepared.order.outlet_id,
        },
      });

      const intent = await withTransaction(dbPool, async (client) =>
        billingRepo.insertGatewayIntent(client, {
          outletId: prepared.order.outlet_id,
          billId: prepared.bill.id,
          orderId: prepared.order.id,
          gatewayOrderId: gwOrder.id,
          preferredMethod: input.method || 'UPI',
          amount: toMoneyString(prepared.amountDec),
          currency: gwOrder.currency || 'INR',
          createdBy: actor.id,
        })
      );

      return {
        intentId: intent.id,
        keyId: razorpayClient.keyId,
        razorpayOrderId: gwOrder.id,
        orderId: prepared.order.id,
        billId: prepared.bill.id,
        billNumber: prepared.bill.bill_number,
        method: intent.preferred_method,
        amount: toMoneyNumber(prepared.amountDec),
        amountPaise: prepared.amountPaise,
        currency: intent.currency,
        receipt: prepared.bill.bill_number,
      };
    },

    async verifyRazorpayPayment({ actor, orderId, input }) {
      if (!razorpayClient || !razorpayClient.isConfigured()) {
        throw conflict(
          'PAYMENT_GATEWAY_UNCONFIGURED',
          'Razorpay credentials are not configured on the server.'
        );
      }

      const validSig = razorpayClient.verifyPaymentSignature({
        razorpayOrderId: input.razorpayOrderId,
        razorpayPaymentId: input.razorpayPaymentId,
        razorpaySignature: input.razorpaySignature,
      });

      if (!validSig) {
        throw badRequest('INVALID_SIGNATURE', 'Razorpay payment signature verification failed.');
      }

      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);

        const intent = await billingRepo.lockGatewayIntentByGatewayOrderId(
          client,
          input.razorpayOrderId
        );
        if (!intent || intent.order_id !== orderId || intent.outlet_id !== order.outlet_id) {
          throw notFound('Razorpay payment order not found for this order.');
        }

        if (intent.status === 'CAPTURED') {
          if (intent.gateway_payment_id === input.razorpayPaymentId) {
            const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
            const formattedBill = formatBillResponse(bundle);
            const existingPayment = formattedBill.payments.find(
              (p) => p.gatewayPaymentId === input.razorpayPaymentId
            );
            return {
              payment: existingPayment,
              bill: formattedBill,
              alreadyCaptured: true,
            };
          }
          throw conflict(
            'GATEWAY_ORDER_ALREADY_CAPTURED',
            'This Razorpay order has already been captured with a different payment ID.'
          );
        }

        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', `Cannot capture payment for a ${order.status} order.`);
        }

        const duplicatePayment = await billingRepo.findPaymentByGatewayPaymentId(
          client,
          input.razorpayPaymentId
        );
        if (duplicatePayment) {
          const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
          return {
            payment: formatPayment(duplicatePayment),
            bill: formatBillResponse(bundle),
            alreadyCaptured: true,
          };
        }

        const method = input.method || intent.preferred_method;
        const payment = await billingRepo.insertPayment(client, {
          outletId: order.outlet_id,
          billId: intent.bill_id,
          orderId,
          method,
          amount: toMoneyString(intent.amount),
          reference: input.razorpayPaymentId,
          recordedBy: actor.id,
          gatewayProvider: 'RAZORPAY',
          gatewayOrderId: input.razorpayOrderId,
          gatewayPaymentId: input.razorpayPaymentId,
        });

        await billingRepo.markGatewayIntentCaptured(client, intent.id, input.razorpayPaymentId);

        await billingRepo.insertAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actionType: 'RAZORPAY_PAYMENT_VERIFIED',
          entityType: 'PAYMENT',
          entityId: payment.id,
          description: `Verified Razorpay ${method} payment ${input.razorpayPaymentId} of ₹${toMoneyString(intent.amount)}`,
          metadata: {
            orderId,
            billId: intent.bill_id,
            razorpayOrderId: input.razorpayOrderId,
            razorpayPaymentId: input.razorpayPaymentId,
          },
        });

        const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
        const formattedBill = formatBillResponse(bundle);
        return {
          payment: formattedBill.payments.find((p) => p.id === payment.id),
          bill: formattedBill,
          alreadyCaptured: false,
        };
      });
    },

    async handleRazorpayWebhook({ rawBody, signature, payload }) {
      if (!razorpayClient || !razorpayClient.isWebhookConfigured()) {
        throw conflict(
          'WEBHOOK_UNCONFIGURED',
          'Razorpay webhook secret is not configured.'
        );
      }

      if (!razorpayClient.verifyWebhookSignature({ rawBody, signature })) {
        throw unauthorized('Invalid Razorpay webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
      }

      const event = payload?.event;
      if (event !== 'payment.captured') {
        return { processed: false, event };
      }

      const paymentEntity = payload?.payload?.payment?.entity;
      const gatewayOrderId = paymentEntity?.order_id;
      const gatewayPaymentId = paymentEntity?.id;
      if (!gatewayOrderId || !gatewayPaymentId) {
        return { processed: false, event };
      }

      return withTransaction(dbPool, async (client) => {
        const intent = await billingRepo.lockGatewayIntentByGatewayOrderId(
          client,
          gatewayOrderId
        );
        if (!intent) {
          return { processed: false, event, reason: 'INTENT_NOT_FOUND' };
        }

        if (intent.status === 'CAPTURED') {
          return { processed: true, alreadyCaptured: true, gatewayOrderId, gatewayPaymentId };
        }

        const existingPay = await billingRepo.findPaymentByGatewayPaymentId(
          client,
          gatewayPaymentId
        );
        if (existingPay) {
          await billingRepo.markGatewayIntentCaptured(client, intent.id, gatewayPaymentId);
          return { processed: true, alreadyCaptured: true, gatewayOrderId, gatewayPaymentId };
        }

        const order = await billingRepo.lockOrderWithOutlet(client, intent.order_id);
        if (!order || order.status === 'CLOSED' || order.status === 'CANCELLED') {
          return { processed: false, event, reason: 'ORDER_NOT_PAYABLE' };
        }

        const method =
          paymentEntity.method === 'card'
            ? 'CARD'
            : paymentEntity.method === 'upi'
              ? 'UPI'
              : intent.preferred_method;

        await billingRepo.insertPayment(client, {
          outletId: intent.outlet_id,
          billId: intent.bill_id,
          orderId: intent.order_id,
          method,
          amount: toMoneyString(intent.amount),
          reference: gatewayPaymentId,
          recordedBy: intent.created_by,
          gatewayProvider: 'RAZORPAY',
          gatewayOrderId,
          gatewayPaymentId,
        });

        await billingRepo.markGatewayIntentCaptured(client, intent.id, gatewayPaymentId);

        await billingRepo.insertAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: intent.created_by,
          actorName: intent.created_by_name || 'Razorpay Webhook',
          actionType: 'RAZORPAY_WEBHOOK_CAPTURED',
          entityType: 'ORDER',
          entityId: order.id,
          description: `Webhook captured Razorpay payment ${gatewayPaymentId} of ₹${toMoneyString(intent.amount)}`,
          metadata: { gatewayOrderId, gatewayPaymentId },
        });

        return { processed: true, alreadyCaptured: false, gatewayOrderId, gatewayPaymentId };
      });
    },

    async closeOrder({ actor, orderId }) {
      return withTransaction(dbPool, async (client) => {
        const order = await lockAccessibleOrder(client, orderId, actor);
        if (order.status === 'CLOSED') {
          throw conflict('ORDER_CLOSED', 'Order is already closed.');
        }
        if (order.status === 'CANCELLED') {
          throw conflict('ORDER_CLOSED', 'Cancelled orders cannot be closed.');
        }

        const readiness = await billingRepo.getOrderReadiness(client, orderId);
        if (readiness.has_unsubmitted) {
          throw conflict('CLOSURE_BLOCKED', 'Send or remove all draft items before closing.');
        }
        if (readiness.has_unready_kot) {
          throw conflict(
            'CLOSURE_BLOCKED',
            'All active kitchen items must be READY before closing the order.'
          );
        }
        if (readiness.active_units <= 0) {
          throw conflict('CLOSURE_BLOCKED', 'Cannot close an empty order with zero chargeable items.');
        }

        const bill = await billingRepo.lockBillByOrderId(client, orderId);
        if (!bill) {
          throw conflict('CLOSURE_BLOCKED', 'A bill must be generated and paid before closing.');
        }

        const payableDec = roundHalfUp2(bill.payable_amount);
        const paidDec = roundHalfUp2(bill.paid_amount);
        if (!paidDec.equals(payableDec)) {
          const remaining = payableDec.minus(paidDec);
          throw conflict(
            'CLOSURE_BLOCKED',
            `Outstanding balance of ₹${toMoneyString(remaining)} must be settled before closing.`
          );
        }

        // Guard trigger requires ACTIVE -> READY_FOR_BILLING before READY_FOR_BILLING -> CLOSED
        if (order.status === 'ACTIVE') {
          await billingRepo.updateOrderStatus(client, orderId, 'READY_FOR_BILLING');
        }
        await billingRepo.updateOrderStatus(client, orderId, 'CLOSED');

        await billingRepo.insertAuditLog(client, {
          brandId: order.brand_id,
          outletId: order.outlet_id,
          actorUserId: actor.id,
          actorName: actor.fullName,
          actionType: 'ORDER_CLOSED',
          entityType: 'ORDER',
          entityId: orderId,
          description: `Bill ${bill.bill_number} settled (${order.table_number ? `Table ${order.table_number}` : 'Takeaway'} · ₹${bill.payable_amount})`,
          metadata: {
            orderNumber: order.order_number,
            billNumber: bill.bill_number,
            payableAmount: bill.payable_amount,
          },
        });

        const bundle = await billingRepo.getBillBundleByOrderId(client, orderId);
        return {
          orderId: bundle.order.id,
          orderNumber: bundle.order.order_number,
          status: bundle.order.status,
          closedAt: bundle.order.closed_at,
          tableId: bundle.order.table_id,
          tableNumber: bundle.order.table_number,
          bill: formatBillResponse(bundle),
        };
      });
    },

    async listPayments({ actor, outletId = null, query = {} }) {
      let targetOutletIds = actor.accessibleOutletIds;
      if (outletId) {
        if (!actor.accessibleOutletIds.includes(outletId)) {
          throw notFound('Outlet not found.');
        }
        targetOutletIds = [outletId];
      } else if (query.outletId) {
        if (!actor.accessibleOutletIds.includes(query.outletId)) {
          throw notFound('Outlet not found.');
        }
        targetOutletIds = [query.outletId];
      }

      if (targetOutletIds.length === 0) {
        return [];
      }

      const rows = await billingRepo.listPayments(dbPool, {
        outletIds: targetOutletIds,
        method: query.method,
        orderId: query.orderId,
        from: query.from,
        to: query.to,
        limit: query.limit || 100,
      });
      return rows.map(formatPayment);
    },
  };
}
