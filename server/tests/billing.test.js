import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import { calculateBillAmounts } from '../src/modules/billing/billing.calculator.js';
import { createRazorpayClient } from '../src/modules/billing/razorpay.client.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const baseEnv = getTestDbEnv();
const hasTestDb = Boolean(baseEnv.databaseUrl);

const TEST_RZP_KEY_ID = 'rzp_test_U5zYgMirFuwvxQ';
const TEST_RZP_KEY_SECRET = 'test_razorpay_secret_key_for_unit_tests';
const TEST_RZP_WEBHOOK_SECRET = 'test_webhook_secret_key_for_unit_tests';

describe('Phase 7 — Billing Calculator Unit Checks (Part C.4a)', () => {
  it('allocates odd-paise fixed discount using largest-remainder tie-breaking and round-half-up tax', () => {
    // 3 identical ₹100.00 lines (subtotal = ₹300.00) with ₹10.00 FIXED discount -> 333 + 333 + 333 paise + 1 remainder -> earliest line gets ₹3.34, others ₹3.33
    const calc = calculateBillAmounts({
      lines: [
        { id: 'l1', item_name_snapshot: 'Dish A', unit_price_snapshot: '100.00', tax_rate_snapshot: '5.00', quantity: 1, cancelled_quantity: 0 },
        { id: 'l2', item_name_snapshot: 'Dish B', unit_price_snapshot: '100.00', tax_rate_snapshot: '5.00', quantity: 1, cancelled_quantity: 0 },
        { id: 'l3', item_name_snapshot: 'Dish C', unit_price_snapshot: '100.00', tax_rate_snapshot: '18.00', quantity: 1, cancelled_quantity: 0 },
      ],
      discountType: 'FIXED',
      discountValue: 10,
      existingPaidAmount: 0,
    });

    expect(calc.subtotal).toBe('300.00');
    expect(calc.discountAmount).toBe('10.00');
    expect(calc.taxableAmount).toBe('290.00');
    expect(calc.lines.map((l) => l.discountShare)).toEqual(['3.34', '3.33', '3.33']);
    // Net bases: 96.66 (5% -> 4.833 -> 4.83), 96.67 (5% -> 4.8335 -> 4.83), 96.67 (18% -> 17.4006 -> 17.40)
    expect(calc.lines.map((l) => l.taxAmount)).toEqual(['4.83', '4.83', '17.40']);
    expect(calc.taxAmount).toBe('27.06');
    expect(calc.payableAmount).toBe('317.06');
  });

  it('caps FIXED discount at subtotal and handles zero-chargeable lines cleanly', () => {
    const calc = calculateBillAmounts({
      lines: [
        { id: 'l1', item_name_snapshot: 'Pizza', unit_price_snapshot: '299.00', tax_rate_snapshot: '5.00', quantity: 2, cancelled_quantity: 1 },
        { id: 'l2', item_name_snapshot: 'Cancelled', unit_price_snapshot: '150.00', tax_rate_snapshot: '5.00', quantity: 1, cancelled_quantity: 1 },
      ],
      discountType: 'FIXED',
      discountValue: 9999,
    });

    expect(calc.lines).toHaveLength(1);
    expect(calc.subtotal).toBe('299.00');
    expect(calc.discountAmount).toBe('299.00');
    expect(calc.taxableAmount).toBe('0.00');
    expect(calc.taxAmount).toBe('0.00');
    expect(calc.payableAmount).toBe('0.00');
  });
});

describe.skipIf(!hasTestDb)('Phase 7 — Billing, Discounts, Split Payments, Razorpay & Order Closure', () => {
  let pool;
  let app;
  let chdOutletId;
  let adminToken;
  let chdStaffToken;
  let mohStaffToken;
  let chdKitchenToken;
  let chdT01Id;
  let chdT02Id;
  let chdT03Id;
  let margheritaId;
  let coffeeId;
  let lotusStemId;
  let rzpOrderSeq = 0;

  beforeAll(async () => {
    pool = createTestPool();
    const summary = await prepareTestDatabase(pool);
    chdOutletId = summary.outlets.CHD;

    const testEnv = {
      ...baseEnv,
      razorpayKeyId: TEST_RZP_KEY_ID,
      razorpayKeySecret: TEST_RZP_KEY_SECRET,
      razorpayWebhookSecret: TEST_RZP_WEBHOOK_SECRET,
    };

    const razorpayClient = createRazorpayClient({
      env: testEnv,
      fetchImpl: async (_url, init) => {
        const parsed = JSON.parse(init.body);
        rzpOrderSeq += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: `order_rzp_test_${String(rzpOrderSeq).padStart(4, '0')}`,
            amount: parsed.amount,
            currency: parsed.currency,
            receipt: parsed.receipt,
            status: 'created',
          }),
        };
      },
    });

    app = createApp({ env: testEnv, dbPool: pool, razorpayClient });

    const [adminRes, chdStaffRes, mohStaffRes, chdKitchenRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'admin@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.moh@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'kitchen.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    adminToken = adminRes.body.data.token;
    chdStaffToken = chdStaffRes.body.data.token;
    mohStaffToken = mohStaffRes.body.data.token;
    chdKitchenToken = chdKitchenRes.body.data.token;

    const { rows: tables } = await pool.query(
      "SELECT id, table_number FROM dining_table WHERE outlet_id = $1 AND table_number IN ('T01', 'T02', 'T03')",
      [chdOutletId]
    );
    for (const t of tables) {
      if (t.table_number === 'T01') chdT01Id = t.id;
      if (t.table_number === 'T02') chdT02Id = t.id;
      if (t.table_number === 'T03') chdT03Id = t.id;
    }

    const { rows: items } = await pool.query(
      "SELECT id, name FROM menu_item WHERE name IN ('Margherita Pizza', 'Iced Cold Coffee', 'Crispy Lotus Stem')"
    );
    for (const item of items) {
      if (item.name === 'Margherita Pizza') margheritaId = item.id;
      if (item.name === 'Iced Cold Coffee') coffeeId = item.id;
      if (item.name === 'Crispy Lotus Stem') lotusStemId = item.id;
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('handles full billing lifecycle: draft block, discounts, split CASH+UPI, freeze enforcement, closure guard, and table release', async () => {
    // 1. Open dine-in order on T01 with 2x Margherita Pizza (299.00 @ 5%) + 1x Iced Cold Coffee (150.00 @ 5%) -> subtotal 748.00
    const createRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT01Id,
        guestCount: 3,
        items: [
          { menuItemId: margheritaId, quantity: 2 },
          { menuItemId: coffeeId, quantity: 1 },
        ],
      });
    expect(createRes.status).toBe(201);
    const orderId = createRes.body.data.id;

    // Preview GET /bill works before sending/persisting
    const previewRes = await request(app)
      .get(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.bill.persisted).toBe(false);
    expect(previewRes.body.data.bill.subtotal).toBe(748);

    // Block generating bill while draft items exist
    const blockedBill = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({});
    expect(blockedBill.status).toBe(409);

    // Send items to kitchen -> ACTIVE
    const sendRes = await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p7-kot-1');
    expect(sendRes.status).toBe(201);
    const kotId = sendRes.body.data.kot.id;

    // Kitchen staff cannot access billing endpoints (403)
    const kitchenBillRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({});
    expect(kitchenBillRes.status).toBe(403);

    // Cross-outlet staff gets 404
    const mohBillRes = await request(app)
      .get(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${mohStaffToken}`);
    expect(mohBillRes.status).toBe(404);

    // Outlet staff cannot apply or modify order discounts (403); Brand Admin applies 10% discount BEFORE bill generation
    const staffDiscRes = await request(app)
      .patch(`/api/orders/${orderId}/discount`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ discountType: 'PERCENT', discountValue: 10 });
    expect(staffDiscRes.status).toBe(403);

    const discRes = await request(app)
      .patch(`/api/orders/${orderId}/discount`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ discountType: 'PERCENT', discountValue: 10 });
    expect(discRes.status).toBe(200);

    const genBillRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({});
    expect(genBillRes.status).toBe(200);
    const generatedBill = genBillRes.body.data.bill;
    expect(generatedBill.persisted).toBe(true);
    expect(generatedBill.billNumber).toMatch(/^CHD-BILL-\d{4}-\d{6}$/);
    expect(generatedBill.isFrozen).toBe(false);
    expect(generatedBill.subtotal).toBe(748);
    expect(generatedBill.discountAmount).toBe(74.8);
    expect(generatedBill.taxableAmount).toBe(673.2);

    // Update discount to FIXED 50 by Brand Admin while unfrozen -> recalculates persisted bill lines
    const fixedDiscRes = await request(app)
      .patch(`/api/orders/${orderId}/discount`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ discountType: 'FIXED', discountValue: 50 });
    expect(fixedDiscRes.status).toBe(200);
    const updatedBill = fixedDiscRes.body.data.bill;
    expect(updatedBill.discountAmount).toBe(50);
    expect(updatedBill.taxableAmount).toBe(698);
    const payableAmount = updatedBill.payableAmount;

    // Record first partial CASH payment of ₹300.00 (with Idempotency-Key)
    const pay1Res = await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p7-pay-cash-300')
      .send({ method: 'CASH', amount: 300, reference: 'Drawer-1' });
    expect(pay1Res.status).toBe(201);
    expect(pay1Res.body.data.bill.isFrozen).toBe(true);
    expect(pay1Res.body.data.bill.paidAmount).toBe(300);

    // Replay same Idempotency-Key -> same response, no double charge!
    const pay1Replay = await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p7-pay-cash-300')
      .send({ method: 'CASH', amount: 300, reference: 'Drawer-1' });
    expect(pay1Replay.status).toBe(201);
    expect(pay1Replay.body.data.bill.paidAmount).toBe(300);

    // Freeze enforcement: discount edit & bill regeneration now blocked with 409 BILL_FROZEN
    const frozenDiscRes = await request(app)
      .patch(`/api/orders/${orderId}/discount`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ discountType: 'NONE', discountValue: null });
    expect(frozenDiscRes.status).toBe(409);
    expect(frozenDiscRes.body.error.code).toBe('BILL_FROZEN');

    const frozenAddItem = await request(app)
      .post(`/api/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ menuItemId: lotusStemId, quantity: 1 });
    expect(frozenAddItem.status).toBe(409);

    // Pay remaining balance in full via UPI
    const remaining = Number((payableAmount - 300).toFixed(2));
    const pay2Res = await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ method: 'UPI', amount: remaining, reference: 'UPI-UTR-998811' });
    expect(pay2Res.status).toBe(201);
    expect(pay2Res.body.data.bill.outstandingBalance).toBe(0);

    // Cannot close order while KOT is still NEW (409 CLOSURE_BLOCKED)
    const blockedCloseRes = await request(app)
      .post(`/api/orders/${orderId}/close`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(blockedCloseRes.status).toBe(409);
    expect(blockedCloseRes.body.error.code).toBe('CLOSURE_BLOCKED');

    // Kitchen starts & marks KOT READY
    const prepRes = await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'PREPARING' });
    expect(prepRes.status).toBe(200);
    const readyRes = await request(app)
      .patch(`/api/kitchen/tickets/${kotId}/status`)
      .set('Authorization', `Bearer ${chdKitchenToken}`)
      .send({ status: 'READY' });
    expect(readyRes.status).toBe(200);

    // Now close order succeeds!
    const closeRes = await request(app)
      .post(`/api/orders/${orderId}/close`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.status).toBe('CLOSED');

    // Table T01 is released and can accept a new DINE_IN order!
    const reopenT01Res = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ orderType: 'DINE_IN', tableId: chdT01Id, guestCount: 2 });
    expect(reopenT01Res.status).toBe(201);

    // Reconciliation views remain 100% consistent
    const { rows: billRec } = await pool.query('SELECT * FROM v_bill_reconciliation');
    expect(billRec).toHaveLength(0);
  }, 360_000);

  it('prevents concurrent overpayment under parallel requests (S11 / OVERPAYMENT)', async () => {
    const createRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT02Id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 1 }],
      });
    const orderId = createRes.body.data.id;

    await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p7-kot-race-1');

    const billRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({});
    const payable = billRes.body.data.bill.payableAmount; // 299 + 5% = 313.95

    // Two concurrent full-amount payments -> exactly one 201 and one 409 OVERPAYMENT
    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/orders/${orderId}/payments`)
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ method: 'CASH', amount: payable }),
      request(app)
        .post(`/api/orders/${orderId}/payments`)
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ method: 'CARD', amount: payable }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const failed = r1.status === 409 ? r1 : r2;
    expect(failed.body.error.code).toBe('OVERPAYMENT');

    const { rows: billRec } = await pool.query('SELECT * FROM v_bill_reconciliation');
    expect(billRec).toHaveLength(0);
  });

  it('supports Razorpay order creation, HMAC verification, signed webhooks, and replay protection', async () => {
    // Open Dine-In order on T03 with Iced Cold Coffee (150 + 5% GST = 157.50)
    const createRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: chdT03Id,
        guestCount: 1,
        items: [{ menuItemId: coffeeId, quantity: 1 }],
      });
    const orderId = createRes.body.data.id;

    await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'p7-rzp-kot');

    // Split part 1: ₹100 via Razorpay UPI (/order + /verify)
    const rzpOrderRes = await request(app)
      .post(`/api/orders/${orderId}/payments/razorpay/order`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ method: 'UPI', amount: 100 });
    expect(rzpOrderRes.status).toBe(201);
    expect(rzpOrderRes.body.data.keyId).toBe(TEST_RZP_KEY_ID);
    expect(rzpOrderRes.body.data.amountPaise).toBe(10000);
    expect(JSON.stringify(rzpOrderRes.body)).not.toContain(TEST_RZP_KEY_SECRET);

    const { razorpayOrderId } = rzpOrderRes.body.data;
    const razorpayPaymentId = 'pay_rzp_test_0001';

    // Bad HMAC signature fails with 400
    const badVerify = await request(app)
      .post(`/api/orders/${orderId}/payments/razorpay/verify`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: '0'.repeat(64),
      });
    expect(badVerify.status).toBe(400);
    expect(badVerify.body.error.code).toBe('INVALID_SIGNATURE');

    // Valid HMAC-SHA256 signature captures ₹100
    const validSig = crypto
      .createHmac('sha256', TEST_RZP_KEY_SECRET)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const okVerify = await request(app)
      .post(`/api/orders/${orderId}/payments/razorpay/verify`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: validSig,
      });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.alreadyCaptured).toBe(false);
    expect(okVerify.body.data.bill.paidAmount).toBe(100);
    expect(okVerify.body.data.payment.gatewayProvider).toBe('RAZORPAY');

    // Replaying /verify does NOT double charge
    const replayVerify = await request(app)
      .post(`/api/orders/${orderId}/payments/razorpay/verify`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: validSig,
      });
    expect(replayVerify.status).toBe(200);
    expect(replayVerify.body.data.alreadyCaptured).toBe(true);
    expect(replayVerify.body.data.bill.paidAmount).toBe(100);

    // Split part 2: remaining balance ₹57.50 via Razorpay webhook
    const rzpOrder2Res = await request(app)
      .post(`/api/orders/${orderId}/payments/razorpay/order`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({ method: 'CARD' });
    expect(rzpOrder2Res.status).toBe(201);
    expect(rzpOrder2Res.body.data.amount).toBe(57.5);

    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_rzp_webhook_0002',
            order_id: rzpOrder2Res.body.data.razorpayOrderId,
            method: 'card',
          },
        },
      },
    });

    // Invalid webhook sig fails 401
    const badWebhook = await request(app)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'deadbeef')
      .send(webhookPayload);
    expect(badWebhook.status).toBe(401);

    const webhookSig = crypto
      .createHmac('sha256', TEST_RZP_WEBHOOK_SECRET)
      .update(webhookPayload)
      .digest('hex');

    const okWebhook = await request(app)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', webhookSig)
      .send(webhookPayload);
    expect(okWebhook.status).toBe(200);
    expect(okWebhook.body.data.processed).toBe(true);
    expect(okWebhook.body.data.alreadyCaptured).toBe(false);

    // Final bill shows full settlement via outlet payment ledger
    const billAfterWebhook = await request(app)
      .get(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`);
    expect(billAfterWebhook.status).toBe(200);
    expect(billAfterWebhook.body.data.bill.paidAmount).toBe(157.5);
    expect(billAfterWebhook.body.data.bill.outstandingBalance).toBe(0);

    const paymentsListRes = await request(app)
      .get(`/api/outlets/${chdOutletId}/payments`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(paymentsListRes.status).toBe(200);
    expect(paymentsListRes.body.data.payments.length).toBeGreaterThanOrEqual(2);

    const { rows: billRec } = await pool.query('SELECT * FROM v_bill_reconciliation');
    expect(billRec).toHaveLength(0);
  });

  it('synchronizes bill total, discount, paidAmount, and outstandingBalance across Floor tables and Orders list after partial payment', async () => {
    const { rows: [freeTbl] } = await pool.query(
      `SELECT id FROM dining_table
       WHERE outlet_id = $1 AND is_active = TRUE
         AND id NOT IN (SELECT table_id FROM orders WHERE outlet_id = $1 AND table_id IS NOT NULL AND status IN ('DRAFT','ACTIVE','READY_FOR_BILLING'))
       ORDER BY table_number ASC LIMIT 1`,
      [chdOutletId]
    );
    const orderRes = await request(app)
      .post(`/api/outlets/${chdOutletId}/orders`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({
        orderType: 'DINE_IN',
        tableId: freeTbl.id,
        guestCount: 2,
        items: [{ menuItemId: margheritaId, quantity: 2 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;

    await request(app)
      .post(`/api/orders/${orderId}/send-to-kitchen`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'sync-test-kot')
      .send({});

    // Apply discount as Brand Admin, generate bill, and record partial payment of ₹100
    await request(app)
      .patch(`/api/orders/${orderId}/discount`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ discountType: 'FIXED', discountValue: 50 });

    const billRes = await request(app)
      .post(`/api/orders/${orderId}/bill`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .send({});
    expect(billRes.status).toBe(200);

    await request(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${chdStaffToken}`)
      .set('Idempotency-Key', 'sync-test-pay-1')
      .send({ method: 'CASH', amount: 100 });

    const [latestBill, tablesRes, ordersRes] = await Promise.all([
      request(app).get(`/api/orders/${orderId}/bill`).set('Authorization', `Bearer ${chdStaffToken}`),
      request(app).get(`/api/outlets/${chdOutletId}/tables`).set('Authorization', `Bearer ${chdStaffToken}`),
      request(app).get(`/api/outlets/${chdOutletId}/orders`).set('Authorization', `Bearer ${chdStaffToken}`),
    ]);

    const billData = latestBill.body.data.bill;
    const tableOrder = tablesRes.body.data.find((t) => t.id === freeTbl.id).activeOrder;
    const listOrder = ordersRes.body.data.find((o) => o.id === orderId);

    expect(tableOrder.totalAmount).toBe(billData.payableAmount);
    expect(tableOrder.discountAmount).toBe(billData.discountAmount);
    expect(tableOrder.paidAmount).toBe(100);
    expect(tableOrder.outstandingBalance).toBe(billData.outstandingBalance);

    expect(listOrder.payableTotal).toBe(billData.payableAmount);
    expect(listOrder.discountAmount).toBe(billData.discountAmount);
    expect(listOrder.paidAmount).toBe(100);
    expect(listOrder.outstandingBalance).toBe(billData.outstandingBalance);
  });
});
