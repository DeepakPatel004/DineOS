export function buildDatePredicate(columnSql, { range = 'TODAY', from = null, to = null }, params) {
  if (from || to) {
    const parts = [];
    if (from) {
      params.push(from);
      parts.push(`${columnSql} >= $${params.length}::timestamptz`);
    }
    if (to) {
      params.push(to);
      parts.push(`${columnSql} <= $${params.length}::timestamptz`);
    }
    return parts.join(' AND ');
  }

  if (range === 'TODAY') {
    return `${columnSql} >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
  }
  if (range === 'YESTERDAY') {
    return `${columnSql} >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 day')
        AND ${columnSql} < (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
  }
  if (range === 'LAST_7_DAYS') {
    return `${columnSql} >= (DATE_TRUNC('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' - INTERVAL '6 days')`;
  }
  return 'TRUE';
}

export function createDashboardRepo(dbPool) {
  return {
    async findBrandOutlets(db, brandId) {
      const { rows } = await db.query(
        `SELECT id, name, code, address, is_active
         FROM outlet
         WHERE brand_id = $1
         ORDER BY created_at ASC, name ASC`,
        [brandId]
      );
      return rows;
    },

    async getDashboardMetricsBundle(db, { brandId, outletIds, range, from, to }) {
      const params = [brandId, outletIds];
      const paymentDateCond = buildDatePredicate('p.created_at', { range, from, to }, params);
      const closedOrderDateCond = buildDatePredicate('COALESCE(o.closed_at, o.opened_at)', { range, from, to }, params);

      const { rows } = await db.query(
        `WITH target_outlets AS (
           SELECT id, name, code, address, is_active
           FROM outlet
           WHERE brand_id = $1 AND id = ANY($2::uuid[])
         ),
         pay_agg AS (
           SELECT
             p.outlet_id,
             COALESCE(SUM(CASE WHEN p.method = 'CASH' THEN p.amount ELSE 0 END), 0)::NUMERIC(12, 2) AS cash_total,
             COALESCE(SUM(CASE WHEN p.method = 'UPI' THEN p.amount ELSE 0 END), 0)::NUMERIC(12, 2) AS upi_total,
             COALESCE(SUM(CASE WHEN p.method = 'CARD' THEN p.amount ELSE 0 END), 0)::NUMERIC(12, 2) AS card_total,
             COALESCE(SUM(p.amount), 0)::NUMERIC(12, 2) AS collected_total
           FROM payment p
           WHERE p.outlet_id = ANY($2::uuid[])
             AND ${paymentDateCond}
           GROUP BY p.outlet_id
         ),
         order_agg AS (
           SELECT
             o.outlet_id,
             COUNT(*) FILTER (
               WHERE o.status = 'CLOSED' AND ${closedOrderDateCond}
             )::INT AS closed_orders,
             COUNT(*) FILTER (
               WHERE o.status IN ('DRAFT', 'ACTIVE', 'READY_FOR_BILLING')
             )::INT AS open_orders,
             COALESCE(SUM(b.tax_amount) FILTER (
               WHERE o.status = 'CLOSED' AND ${closedOrderDateCond}
             ), 0)::NUMERIC(12, 2) AS closed_tax_amount,
             COALESCE(SUM(b.discount_amount) FILTER (
               WHERE o.status = 'CLOSED' AND ${closedOrderDateCond}
             ), 0)::NUMERIC(12, 2) AS closed_discount_amount
           FROM orders o
           LEFT JOIN bill b ON b.order_id = o.id
           WHERE o.outlet_id = ANY($2::uuid[])
           GROUP BY o.outlet_id
         ),
         kot_agg AS (
           SELECT
             k.outlet_id,
             COUNT(*) FILTER (WHERE k.status IN ('NEW', 'PREPARING'))::INT AS pending_kots
           FROM kot k
           WHERE k.outlet_id = ANY($2::uuid[])
           GROUP BY k.outlet_id
         ),
         stock_agg AS (
           SELECT
             oib.outlet_id,
             COUNT(*) FILTER (
               WHERE oib.balance <= COALESCE(oib.low_stock_threshold, i.low_stock_threshold)
             )::INT AS low_stock_count
           FROM outlet_inventory_balance oib
           JOIN ingredient i ON i.id = oib.ingredient_id AND i.is_active = TRUE
           WHERE oib.outlet_id = ANY($2::uuid[])
           GROUP BY oib.outlet_id
         ),
         table_agg AS (
           SELECT
             dt.outlet_id,
             COUNT(*) FILTER (WHERE dt.is_active = TRUE)::INT AS table_count,
             COALESCE(SUM(dt.seating_capacity) FILTER (WHERE dt.is_active = TRUE), 0)::INT AS total_seats
           FROM dining_table dt
           WHERE dt.outlet_id = ANY($2::uuid[])
           GROUP BY dt.outlet_id
         )
         SELECT
           to_out.id AS outlet_id,
           to_out.name AS outlet_name,
           to_out.code,
           to_out.address,
           to_out.is_active,
           COALESCE(pa.cash_total, 0)::NUMERIC(12, 2) AS cash_total,
           COALESCE(pa.upi_total, 0)::NUMERIC(12, 2) AS upi_total,
           COALESCE(pa.card_total, 0)::NUMERIC(12, 2) AS card_total,
           COALESCE(pa.collected_total, 0)::NUMERIC(12, 2) AS collected_total,
           COALESCE(oa.closed_orders, 0)::INT AS closed_orders,
           COALESCE(oa.open_orders, 0)::INT AS open_orders,
           COALESCE(oa.closed_tax_amount, 0)::NUMERIC(12, 2) AS closed_tax_amount,
           COALESCE(oa.closed_discount_amount, 0)::NUMERIC(12, 2) AS closed_discount_amount,
           COALESCE(ka.pending_kots, 0)::INT AS pending_kots,
           COALESCE(sa.low_stock_count, 0)::INT AS low_stock_count,
           COALESCE(ta.table_count, 0)::INT AS table_count,
           COALESCE(ta.total_seats, 0)::INT AS total_seats
         FROM target_outlets to_out
         LEFT JOIN pay_agg pa ON pa.outlet_id = to_out.id
         LEFT JOIN order_agg oa ON oa.outlet_id = to_out.id
         LEFT JOIN kot_agg ka ON ka.outlet_id = to_out.id
         LEFT JOIN stock_agg sa ON sa.outlet_id = to_out.id
         LEFT JOIN table_agg ta ON ta.outlet_id = to_out.id
         ORDER BY to_out.name ASC`,
        params
      );

      return rows;
    },

    async getTopSellingItems(db, { outletIds, range, from, to, limit = 10 }) {
      const params = [outletIds];
      const dateCond = buildDatePredicate('COALESCE(o.closed_at, o.opened_at)', { range, from, to }, params);
      params.push(limit);

      const { rows } = await db.query(
        `SELECT
           ol.menu_item_id,
           bl.item_name_snapshot AS item_name,
           SUM(bl.chargeable_quantity)::INT AS quantity_sold,
           SUM(bl.net_base)::NUMERIC(12, 2) AS net_revenue,
           SUM(bl.tax_amount)::NUMERIC(12, 2) AS tax_collected,
           SUM(bl.line_total)::NUMERIC(12, 2) AS gross_revenue
         FROM bill_line bl
         JOIN bill b ON b.id = bl.bill_id
         JOIN orders o ON o.id = b.order_id
         JOIN order_line ol ON ol.id = bl.order_line_id
         WHERE o.outlet_id = ANY($1::uuid[])
           AND o.status = 'CLOSED'
           AND ${dateCond}
         GROUP BY ol.menu_item_id, bl.item_name_snapshot
         ORDER BY gross_revenue DESC, quantity_sold DESC
         LIMIT $${params.length}`,
        params
      );
      return rows;
    },

    async getReconciliationStatus(db) {
      const { rows } = await db.query(
        `SELECT
           (SELECT COUNT(*)::INT FROM v_inventory_reconciliation) AS inventory_mismatches,
           (SELECT COUNT(*)::INT FROM v_order_line_reconciliation) AS order_line_mismatches,
           (SELECT COUNT(*)::INT FROM v_bill_reconciliation) AS bill_mismatches`
      );
      return rows[0];
    },
  };
}
