export function createBillingRepo(dbPool) {
  return {
    async findOrderMeta(db, orderId) {
      const { rows } = await db.query(
        'SELECT id, brand_id, outlet_id, status FROM orders WHERE id = $1',
        [orderId]
      );
      return rows[0] || null;
    },

    async lockOrderWithOutlet(client, orderId) {
      const { rows } = await client.query(
        `SELECT
           o.*,
           outl.code AS outlet_code,
           outl.name AS outlet_name,
           dt.table_number
         FROM orders o
         JOIN outlet outl ON outl.id = o.outlet_id
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         WHERE o.id = $1
         FOR UPDATE OF o`,
        [orderId]
      );
      return rows[0] || null;
    },

    async lockBillByOrderId(client, orderId) {
      const { rows } = await client.query(
        'SELECT * FROM bill WHERE order_id = $1 FOR UPDATE',
        [orderId]
      );
      return rows[0] || null;
    },

    async findOrderLines(db, orderId) {
      const { rows } = await db.query(
        'SELECT * FROM order_line WHERE order_id = $1 ORDER BY created_at ASC, id ASC',
        [orderId]
      );
      return rows;
    },

    async nextBillCounter(client, outletId, periodKey) {
      const { rows } = await client.query(
        "SELECT next_outlet_counter($1, 'BILL', $2) AS val",
        [outletId, periodKey]
      );
      return rows[0].val;
    },

    async updateOrderDiscount(client, orderId, discountType, discountValue) {
      await client.query(
        `UPDATE orders
         SET discount_type = $2,
             discount_value = $3,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, discountType, discountValue]
      );
    },

    async updateOrderStatus(client, orderId, status) {
      if (status === 'CLOSED') {
        await client.query(
          `UPDATE orders
           SET status = 'CLOSED',
               closed_at = COALESCE(closed_at, NOW()),
               updated_at = NOW()
           WHERE id = $1`,
          [orderId]
        );
      } else {
        await client.query(
          `UPDATE orders
           SET status = $2,
               updated_at = NOW()
           WHERE id = $1`,
          [orderId, status]
        );
      }
    },

    async insertBill(client, {
      outletId,
      orderId,
      billNumber,
      discountType,
      discountValue,
      subtotal,
      discountAmount,
      taxableAmount,
      taxAmount,
      payableAmount,
      createdBy,
    }) {
      const { rows } = await client.query(
        `INSERT INTO bill (
           outlet_id, order_id, bill_number, discount_type, discount_value,
           subtotal, discount_amount, taxable_amount, tax_amount, payable_amount, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          outletId,
          orderId,
          billNumber,
          discountType,
          discountValue,
          subtotal,
          discountAmount,
          taxableAmount,
          taxAmount,
          payableAmount,
          createdBy,
        ]
      );
      return rows[0];
    },

    async updateUnfrozenBill(client, {
      billId,
      discountType,
      discountValue,
      subtotal,
      discountAmount,
      taxableAmount,
      taxAmount,
      payableAmount,
    }) {
      const { rows } = await client.query(
        `UPDATE bill
         SET discount_type = $2,
             discount_value = $3,
             subtotal = $4,
             discount_amount = $5,
             taxable_amount = $6,
             tax_amount = $7,
             payable_amount = $8,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          billId,
          discountType,
          discountValue,
          subtotal,
          discountAmount,
          taxableAmount,
          taxAmount,
          payableAmount,
        ]
      );
      return rows[0];
    },

    async deleteBillLines(client, billId) {
      await client.query('DELETE FROM bill_line WHERE bill_id = $1', [billId]);
    },

    async insertBillLinesBatch(client, { billId, outletId, lines }) {
      if (lines.length === 0) return;
      await client.query(
        `INSERT INTO bill_line (
           bill_id, outlet_id, order_line_id, item_name_snapshot,
           chargeable_quantity, unit_price_snapshot, tax_rate_snapshot,
           line_base, discount_share, net_base, tax_amount, line_total
         )
         SELECT
           $1, $2, t.order_line_id, t.item_name_snapshot,
           t.chargeable_quantity, t.unit_price_snapshot, t.tax_rate_snapshot,
           t.line_base, t.discount_share, t.net_base, t.tax_amount, t.line_total
         FROM UNNEST(
           $3::uuid[], $4::text[], $5::int[], $6::numeric[], $7::numeric[],
           $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[], $12::numeric[]
         ) AS t(
           order_line_id, item_name_snapshot, chargeable_quantity, unit_price_snapshot, tax_rate_snapshot,
           line_base, discount_share, net_base, tax_amount, line_total
         )`,
        [
          billId,
          outletId,
          lines.map((l) => l.orderLineId),
          lines.map((l) => l.itemNameSnapshot),
          lines.map((l) => l.chargeableQuantity),
          lines.map((l) => l.unitPriceSnapshot),
          lines.map((l) => l.taxRateSnapshot),
          lines.map((l) => l.lineBase),
          lines.map((l) => l.discountShare),
          lines.map((l) => l.netBase),
          lines.map((l) => l.taxAmount),
          lines.map((l) => l.lineTotal),
        ]
      );
    },

    async getOrderReadiness(client, orderId) {
      const { rows } = await client.query(
        `SELECT
           EXISTS (
             SELECT 1 FROM order_line WHERE order_id = $1 AND quantity > submitted_quantity
           ) AS has_unsubmitted,
           EXISTS (
             SELECT 1
             FROM kot k
             JOIN kot_line kl ON kl.kot_id = k.id
             WHERE k.order_id = $1
               AND (kl.quantity - kl.cancelled_quantity) > 0
               AND k.status <> 'READY'
           ) AS has_unready_kot,
           COALESCE((
             SELECT SUM(quantity - cancelled_quantity)::int
             FROM order_line
             WHERE order_id = $1
           ), 0) AS active_units`,
        [orderId]
      );
      return rows[0];
    },

    async getBillBundleByOrderId(db, orderId) {
      const { rows } = await db.query(
        `SELECT
           o.*,
           outl.code AS outlet_code,
           dt.table_number,
           (SELECT ROW_TO_JSON(b_sub) FROM (
             SELECT * FROM bill b WHERE b.order_id = o.id
           ) b_sub) AS bill_json,
           COALESCE((
             SELECT JSON_AGG(bl ORDER BY bl.created_at ASC, bl.id ASC)
             FROM bill_line bl
             JOIN bill b ON b.id = bl.bill_id
             WHERE b.order_id = o.id
           ), '[]'::json) AS bill_lines_json,
           COALESCE((
             SELECT JSON_AGG(p_obj ORDER BY p_obj->>'created_at' ASC, p_obj->>'id' ASC)
             FROM (
               SELECT JSON_BUILD_OBJECT(
                 'id', p.id,
                 'outlet_id', p.outlet_id,
                 'bill_id', p.bill_id,
                 'order_id', p.order_id,
                 'method', p.method,
                 'amount', p.amount,
                 'reference', p.reference,
                 'gateway_provider', p.gateway_provider,
                 'gateway_order_id', p.gateway_order_id,
                 'gateway_payment_id', p.gateway_payment_id,
                 'recorded_by', p.recorded_by,
                 'recorded_by_name', u.full_name,
                 'created_at', p.created_at
               ) AS p_obj
               FROM payment p
               LEFT JOIN app_user u ON u.id = p.recorded_by
               WHERE p.order_id = o.id
             ) p_sub
           ), '[]'::json) AS payments_json
         FROM orders o
         JOIN outlet outl ON outl.id = o.outlet_id
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         WHERE o.id = $1`,
        [orderId]
      );
      const orderRow = rows[0];
      if (!orderRow) return null;

      return {
        order: orderRow,
        bill: orderRow.bill_json || null,
        billLines: orderRow.bill_lines_json || [],
        payments: orderRow.payments_json || [],
      };
    },

    async insertPayment(client, {
      outletId,
      billId,
      orderId,
      method,
      amount,
      reference,
      recordedBy,
      gatewayProvider = 'MANUAL',
      gatewayOrderId = null,
      gatewayPaymentId = null,
    }) {
      const { rows } = await client.query(
        `INSERT INTO payment (
           outlet_id, bill_id, order_id, method, amount, reference, recorded_by,
           gateway_provider, gateway_order_id, gateway_payment_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          outletId,
          billId,
          orderId,
          method,
          amount,
          reference || null,
          recordedBy,
          gatewayProvider,
          gatewayOrderId,
          gatewayPaymentId,
        ]
      );
      return rows[0];
    },

    async insertGatewayIntent(client, {
      outletId,
      billId,
      orderId,
      gatewayOrderId,
      preferredMethod,
      amount,
      currency = 'INR',
      createdBy,
    }) {
      const { rows } = await client.query(
        `INSERT INTO payment_gateway_intent (
           outlet_id, bill_id, order_id, provider, gateway_order_id,
           preferred_method, amount, currency, status, created_by
         )
         VALUES ($1, $2, $3, 'RAZORPAY', $4, $5, $6, $7, 'CREATED', $8)
         RETURNING *`,
        [outletId, billId, orderId, gatewayOrderId, preferredMethod, amount, currency, createdBy]
      );
      return rows[0];
    },

    async lockGatewayIntentByGatewayOrderId(client, gatewayOrderId) {
      const { rows } = await client.query(
        `SELECT pgi.*, u.full_name AS created_by_name
         FROM payment_gateway_intent pgi
         LEFT JOIN app_user u ON u.id = pgi.created_by
         WHERE pgi.gateway_order_id = $1
         FOR UPDATE OF pgi`,
        [gatewayOrderId]
      );
      return rows[0] || null;
    },

    async markGatewayIntentCaptured(client, intentId, gatewayPaymentId) {
      const { rows } = await client.query(
        `UPDATE payment_gateway_intent
         SET status = 'CAPTURED',
             gateway_payment_id = $2,
             captured_at = NOW(),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [intentId, gatewayPaymentId]
      );
      return rows[0];
    },

    async findPaymentByGatewayPaymentId(db, gatewayPaymentId) {
      const { rows } = await db.query(
        `SELECT p.*, u.full_name AS recorded_by_name
         FROM payment p
         LEFT JOIN app_user u ON u.id = p.recorded_by
         WHERE p.gateway_payment_id = $1`,
        [gatewayPaymentId]
      );
      return rows[0] || null;
    },

    async listPayments(db, { outletIds, method, orderId, from, to, limit = 100 }) {
      const conditions = ['p.outlet_id = ANY($1::uuid[])'];
      const params = [outletIds];

      if (method) {
        params.push(method);
        conditions.push(`p.method = $${params.length}`);
      }
      if (orderId) {
        params.push(orderId);
        conditions.push(`p.order_id = $${params.length}`);
      }
      if (from) {
        params.push(from);
        conditions.push(`p.created_at >= $${params.length}`);
      }
      if (to) {
        params.push(to);
        conditions.push(`p.created_at <= $${params.length}`);
      }

      params.push(limit);

      const { rows } = await db.query(
        `SELECT
           p.*,
           b.bill_number,
           o.order_number,
           o.order_type,
           dt.table_number,
           u.full_name AS recorded_by_name
         FROM payment p
         JOIN bill b ON b.id = p.bill_id
         JOIN orders o ON o.id = p.order_id
         LEFT JOIN dining_table dt ON dt.id = o.table_id
         LEFT JOIN app_user u ON u.id = p.recorded_by
         WHERE ${conditions.join(' AND ')}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $${params.length}`,
        params
      );
      return rows;
    },

    async insertAuditLog(client, {
      brandId,
      outletId,
      actorUserId,
      actorName,
      actionType,
      entityType,
      entityId,
      description,
      metadata = {},
    }) {
      await client.query(
        `INSERT INTO audit_log (
           brand_id, outlet_id, actor_user_id, action, entity_type, entity_id, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
          brandId,
          outletId,
          actorUserId,
          actionType,
          entityType,
          entityId,
          JSON.stringify({ ...metadata, description, actorName }),
        ]
      );
    },
  };
}
