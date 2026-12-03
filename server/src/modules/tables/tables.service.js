import { withTransaction } from '../../common/db/pool.js';
import { badRequest, conflict, notFound } from '../../common/errors/AppError.js';
import { calculateBillAmounts } from '../billing/billing.calculator.js';

export const FLOOR_CANVAS = {
  MAX_WIDTH: 1400,
  MAX_HEIGHT: 900,
  BORDER_PAD: 28,
  CHAIR_BUFFER: 20,
};

const TABLE_SHAPE_RULES = {
  round: { min: 2, max: 6, step: 1, label: 'Round Bistro' },
  square: { min: 2, max: 4, step: 2, label: 'Square' },
  rectangle: { min: 4, max: 10, step: 2, label: 'Dining Table' },
  booth: { min: 2, max: 6, step: 2, label: 'Booth' },
  'bar-top': { min: 2, max: 6, step: 1, label: 'High Top' },
};

function getShapeDefaultSize(shape, capacity = 4) {
  switch (shape) {
    case 'round':
      return { width: 100, height: 100 };
    case 'square':
      return { width: 108, height: 98 };
    case 'rectangle':
      return { width: capacity >= 10 ? 204 : capacity >= 8 ? 184 : 168, height: 94 };
    case 'booth':
      return { width: capacity >= 6 ? 156 : 124, height: 92 };
    case 'bar-top':
      return { width: capacity >= 5 ? 156 : capacity >= 4 ? 132 : 108, height: 74 };
    default:
      return { width: 108, height: 98 };
  }
}

function assertValidShapeCapacity(shape, capacity) {
  const rule = TABLE_SHAPE_RULES[shape];
  if (!rule) return;
  if (capacity < rule.min || capacity > rule.max) {
    throw badRequest(
      'INVALID_TABLE_CAPACITY',
      `${rule.label} supports ${rule.min}–${rule.max} seats.`
    );
  }
  if ((capacity - rule.min) % rule.step !== 0) {
    throw badRequest(
      'INVALID_TABLE_CAPACITY',
      `${rule.label} seating must be in multiples of ${rule.step} (e.g. even pairs).`
    );
  }
}

function tablesOverlap(a, b, buffer = FLOOR_CANVAS.CHAIR_BUFFER) {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + buffer &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + buffer
  );
}

function assertWithinFloorBounds({ x, y, width, height }) {
  const minX = Math.ceil(width / 2 + FLOOR_CANVAS.BORDER_PAD);
  const maxX = Math.floor(FLOOR_CANVAS.MAX_WIDTH - width / 2 - FLOOR_CANVAS.BORDER_PAD);
  const minY = Math.ceil(height / 2 + FLOOR_CANVAS.BORDER_PAD);
  const maxY = Math.floor(FLOOR_CANVAS.MAX_HEIGHT - height / 2 - FLOOR_CANVAS.BORDER_PAD);

  if (x < minX || x > maxX || y < minY || y > maxY) {
    throw badRequest(
      'TABLE_OUT_OF_BOUNDS',
      `Table position (${x}, ${y}) is outside the floor boundary (allowed X: ${minX}..${maxX}, Y: ${minY}..${maxY}).`
    );
  }
}

function assertNoTableOverlap({ candidate, existingTables, ignoreTableId = null }) {
  for (const other of existingTables) {
    if (ignoreTableId && other.id === ignoreTableId) continue;
    if (
      tablesOverlap(
        candidate,
        {
          x: other.pos_x,
          y: other.pos_y,
          width: other.width,
          height: other.height,
        }
      )
    ) {
      throw conflict(
        'TABLE_OVERLAP',
        `Table position overlaps with Table ${other.table_number} on ${other.floor_name}.`
      );
    }
  }
}

function findFreeFloorPosition({ width, height, existingTables }) {
  const minX = Math.ceil(width / 2 + FLOOR_CANVAS.BORDER_PAD + 12);
  const maxX = Math.floor(FLOOR_CANVAS.MAX_WIDTH - width / 2 - FLOOR_CANVAS.BORDER_PAD);
  const minY = Math.ceil(height / 2 + FLOOR_CANVAS.BORDER_PAD + 12);
  const maxY = Math.floor(FLOOR_CANVAS.MAX_HEIGHT - height / 2 - FLOOR_CANVAS.BORDER_PAD);

  for (let y = minY; y <= maxY; y += 36) {
    for (let x = minX; x <= maxX; x += 36) {
      const candidate = { x, y, width, height };
      const collides = existingTables.some((other) =>
        tablesOverlap(candidate, {
          x: other.pos_x,
          y: other.pos_y,
          width: other.width,
          height: other.height,
        })
      );
      if (!collides) {
        return { x, y };
      }
    }
  }

  throw conflict(
    'FLOOR_FULL',
    'No non-overlapping space remains on this floor for a new table.'
  );
}

function slugifyFloor(name) {
  return (name || 'main-floor')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function deriveTableStatus(orderStatus) {
  if (!orderStatus) return 'AVAILABLE';
  if (orderStatus === 'READY_FOR_BILLING') return 'BILL_PENDING';
  return 'OCCUPIED';
}

function mapTableRow(row) {
  const derivedStatus = deriveTableStatus(row.order_status);
  const mappedItems = Array.isArray(row.active_items_json)
    ? row.active_items_json.map((it) => ({
        id: it.id,
        menuItemId: it.menuItemId,
        name: it.name,
        quantity: Number(it.quantity),
        unitPrice: Number(it.unitPrice),
        taxRate: Number(it.taxRate),
        submittedQuantity: Number(it.submittedQuantity),
        status: it.status,
        notes: it.notes || '',
      }))
    : [];

  let subtotal = Number(row.order_subtotal || 0);
  let discountAmount = 0;
  let taxAmount = Number(row.order_tax_amount || 0);
  let totalAmount = Number((subtotal + taxAmount).toFixed(2));
  const paidAmount = Number(row.bill_paid_amount || 0);

  if (row.order_id) {
    if (row.bill_payable_amount !== null && row.bill_payable_amount !== undefined) {
      subtotal = Number(row.bill_subtotal ?? subtotal);
      discountAmount = Number(row.bill_discount_amount ?? 0);
      taxAmount = Number(row.bill_tax_amount ?? taxAmount);
      totalAmount = Number(row.bill_payable_amount);
    } else {
      const calc = calculateBillAmounts({
        lines: mappedItems.map((it) => ({
          id: it.id,
          itemNameSnapshot: it.name,
          quantity: it.quantity,
          cancelledQuantity: 0,
          unitPriceSnapshot: it.unitPrice,
          taxRateSnapshot: it.taxRate,
        })),
        discountType: row.order_discount_type,
        discountValue: row.order_discount_value,
        existingPaidAmount: paidAmount,
      });
      subtotal = calc.subtotalNumber;
      discountAmount = calc.discountAmountNumber;
      taxAmount = calc.taxAmountNumber;
      totalAmount = calc.payableAmountNumber;
    }
  }
  const outstandingBalance = Math.max(0, Number((totalAmount - paidAmount).toFixed(2)));
  const elapsedMinutes = row.opened_at
    ? Math.max(0, Math.floor((Date.now() - new Date(row.opened_at).getTime()) / 60_000))
    : 0;

  return {
    id: row.id,
    outletId: row.outlet_id,
    floorId: slugifyFloor(row.floor_name),
    floorName: row.floor_name,
    tableNumber: row.table_number,
    capacity: row.seating_capacity,
    seatingCapacity: row.seating_capacity,
    shape: row.shape,
    x: row.pos_x,
    y: row.pos_y,
    width: row.width,
    height: row.height,
    isActive: row.is_active,
    derivedStatus,
    activeOrder: row.order_id
      ? {
          id: row.order_id,
          orderNumber: row.order_number,
          orderType: row.order_type,
          state: row.order_status,
          guestCount: row.guest_count,
          openedAt: row.opened_at,
          elapsedMinutes,
          serverName: row.server_name || 'Staff',
          notes: row.order_notes || '',
          itemCount: row.order_item_count,
          items: mappedItems,
          kotSummary: {
            totalKots: row.total_kots,
            pendingCount: row.pending_kots,
            preparingCount: row.preparing_kots,
            readyCount: row.ready_kots,
          },
          billNumber: row.bill_number || null,
          billFrozen: Boolean(row.bill_frozen),
          subtotal,
          discountAmount,
          taxAmount,
          totalAmount,
          paidAmount,
          outstandingBalance,
        }
      : null,
  };
}

export function createTablesService({ tablesRepo, dbPool }) {
  return {
    async listFloors({ outletId }) {
      const rows = await tablesRepo.listFloorsByOutlet(outletId);
      return rows.map((row) => ({
        id: slugifyFloor(row.floor_name),
        outletId,
        name: row.floor_name,
        code: slugifyFloor(row.floor_name).toUpperCase(),
        tableCount: row.table_count,
        availableCount: row.available_count,
        occupiedCount: row.occupied_count,
        billPendingCount: row.bill_pending_count,
      }));
    },

    async listTables({ outletId, floorFilter, includeInactive }) {
      const rows = await tablesRepo.listTablesByOutlet(outletId, { includeInactive });
      const mapped = rows.map(mapTableRow);
      if (!floorFilter) {
        return mapped;
      }
      const targetSlug = slugifyFloor(decodeURIComponent(floorFilter));
      return mapped.filter((t) => t.floorId === targetSlug);
    },

    async getTableActiveOrder({ outletId, tableId }) {
      const rows = await tablesRepo.listTablesByOutlet(outletId, { includeInactive: true });
      const row = rows.find((r) => r.id === tableId);
      if (!row) {
        throw notFound('Table not found.');
      }
      const mapped = mapTableRow(row);
      return {
        table: mapped,
        activeOrder: mapped.activeOrder,
      };
    },

    async createTable({ actor, outletId, input }) {
      return withTransaction(dbPool, async (client) => {
        assertValidShapeCapacity(input.shape, input.seatingCapacity);
        const shapeSize = getShapeDefaultSize(input.shape, input.seatingCapacity);
        const width = input.width ?? shapeSize.width;
        const height = input.height ?? shapeSize.height;

        const floorTables = await tablesRepo.lockActiveFloorTables(
          client,
          outletId,
          input.floorName
        );

        let posX = input.posX;
        let posY = input.posY;
        if (posX === undefined || posY === undefined) {
          const auto = findFreeFloorPosition({ width, height, existingTables: floorTables });
          posX = posX ?? auto.x;
          posY = posY ?? auto.y;
        }

        assertWithinFloorBounds({ x: posX, y: posY, width, height });
        if (input.isActive !== false) {
          assertNoTableOverlap({
            candidate: { x: posX, y: posY, width, height },
            existingTables: floorTables,
          });
        }

        const cleanNumber = input.tableNumber.trim();
        const cleanFloor = input.floorName.trim();
        const existingSameNumber = await tablesRepo.findTableByOutletFloorAndNumber(
          client,
          outletId,
          cleanFloor,
          cleanNumber
        );
        if (existingSameNumber && existingSameNumber.is_active) {
          throw conflict(
            'TABLE_NUMBER_EXISTS',
            `Table ${existingSameNumber.table_number} already exists on "${existingSameNumber.floor_name}" in this outlet.`
          );
        }

        let inserted;
        try {
          if (existingSameNumber && !existingSameNumber.is_active) {
            inserted = await tablesRepo.updateTable(client, existingSameNumber.id, {
              tableNumber: cleanNumber,
              floorName: cleanFloor,
              seatingCapacity: input.seatingCapacity,
              shape: input.shape,
              posX,
              posY,
              width,
              height,
              isActive: input.isActive !== false,
            });
          } else {
            inserted = await tablesRepo.insertTable(client, {
              outletId,
              tableNumber: cleanNumber,
              floorName: cleanFloor,
              seatingCapacity: input.seatingCapacity,
              shape: input.shape,
              posX,
              posY,
              width,
              height,
              isActive: input.isActive,
            });
          }
        } catch (err) {
          if (err.code === '23505') {
            throw conflict(
              'TABLE_NUMBER_EXISTS',
              `Table ${cleanNumber} already exists on "${cleanFloor}" in this outlet.`
            );
          }
          throw err;
        }

        await tablesRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'TABLE_CREATED',
          entityType: 'dining_table',
          entityId: inserted.id,
          metadata: {
            tableNumber: inserted.table_number,
            seatingCapacity: inserted.seating_capacity,
            floorName: inserted.floor_name,
            posX,
            posY,
          },
        });

        return mapTableRow(inserted);
      });
    },

    async updateTable({ actor, tableId, input }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await tablesRepo.findTableByIdInBrand(client, tableId, actor.brandId);
        if (!existing) {
          throw notFound('Table not found.');
        }

        if (input.isActive === false && existing.has_open_order) {
          throw conflict(
            'TABLE_OCCUPIED',
            'Cannot deactivate a table while an open dine-in order is active.'
          );
        }

        const nextShape = input.shape ?? existing.shape;
        const nextCapacity = input.seatingCapacity ?? existing.seating_capacity;
        if (input.shape !== undefined || input.seatingCapacity !== undefined) {
          assertValidShapeCapacity(nextShape, nextCapacity);
        }
        const shapeOrCapChanged = input.shape !== undefined || input.seatingCapacity !== undefined;
        const shapeDefaults = getShapeDefaultSize(nextShape, nextCapacity);
        const nextWidth =
          input.width ?? (shapeOrCapChanged ? shapeDefaults.width : existing.width);
        const nextHeight =
          input.height ?? (shapeOrCapChanged ? shapeDefaults.height : existing.height);
        const nextFloorName = input.floorName ?? existing.floor_name;
        const nextPosX = input.posX ?? existing.pos_x;
        const nextPosY = input.posY ?? existing.pos_y;
        const nextIsActive = input.isActive ?? existing.is_active;

        const geometryOrActiveChanged =
          input.posX !== undefined ||
          input.posY !== undefined ||
          input.width !== undefined ||
          input.height !== undefined ||
          input.shape !== undefined ||
          input.seatingCapacity !== undefined ||
          input.floorName !== undefined ||
          input.isActive === true;

        if (geometryOrActiveChanged && nextIsActive) {
          assertWithinFloorBounds({
            x: nextPosX,
            y: nextPosY,
            width: nextWidth,
            height: nextHeight,
          });

          const floorTables = await tablesRepo.lockActiveFloorTables(
            client,
            existing.outlet_id,
            nextFloorName
          );
          assertNoTableOverlap({
            candidate: { x: nextPosX, y: nextPosY, width: nextWidth, height: nextHeight },
            existingTables: floorTables,
            ignoreTableId: tableId,
          });
        }

        const updatePayload = {
          ...input,
          ...(shapeOrCapChanged && input.width === undefined ? { width: shapeDefaults.width } : {}),
          ...(shapeOrCapChanged && input.height === undefined ? { height: shapeDefaults.height } : {}),
        };

        const targetFloor = (input.floorName ?? existing.floor_name).trim();
        const targetNumber = (input.tableNumber ?? existing.table_number).trim();
        const movingIdentity =
          targetFloor.toLowerCase() !== existing.floor_name.toLowerCase() ||
          targetNumber.toLowerCase() !== existing.table_number.toLowerCase();

        if (movingIdentity) {
          const conflictRow = await tablesRepo.findTableByOutletFloorAndNumber(
            client,
            existing.outlet_id,
            targetFloor,
            targetNumber
          );
          if (conflictRow && conflictRow.id !== tableId) {
            if (conflictRow.is_active) {
              throw conflict(
                'TABLE_NUMBER_EXISTS',
                `Table ${conflictRow.table_number} already exists on "${conflictRow.floor_name}" in this outlet.`
              );
            }
            const archivedLabel = `${conflictRow.table_number}_OLD_${conflictRow.id.slice(0, 6)}`;
            await tablesRepo.updateTable(client, conflictRow.id, { tableNumber: archivedLabel });
          }
        }

        let updated;
        try {
          updated = await tablesRepo.updateTable(client, tableId, updatePayload);
        } catch (err) {
          if (err.code === '23505') {
            throw conflict(
              'TABLE_NUMBER_EXISTS',
              `Table ${targetNumber} already exists on "${targetFloor}" in this outlet.`
            );
          }
          throw err;
        }

        const updatedFields = Object.keys(input);
        const positionOnly = updatedFields.every((k) => k === 'posX' || k === 'posY');
        await tablesRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId: existing.outlet_id,
          actorUserId: actor.id,
          action: 'TABLE_UPDATED',
          entityType: 'dining_table',
          entityId: tableId,
          metadata: {
            tableNumber: updated?.table_number || existing.table_number,
            floorName: updated?.floor_name || existing.floor_name,
            updatedFields,
            positionOnly,
          },
        });

        return mapTableRow(updated || existing);
      });
    },

    async deleteTable({ actor, tableId }) {
      return withTransaction(dbPool, async (client) => {
        const existing = await tablesRepo.findTableByIdInBrand(client, tableId, actor.brandId);
        if (!existing) {
          throw notFound('Table not found.');
        }
        if (existing.has_open_order) {
          throw conflict('TABLE_OCCUPIED', 'Cannot remove a table while an open dine-in order is active.');
        }

        const hasHistory = await tablesRepo.hasTableOrderHistory(client, tableId);
        if (hasHistory) {
          await tablesRepo.updateTable(client, tableId, { isActive: false });
        } else {
          await tablesRepo.deleteTableHard(client, tableId);
        }

        await tablesRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId: existing.outlet_id,
          actorUserId: actor.id,
          action: 'TABLE_REMOVED',
          entityType: 'dining_table',
          entityId: tableId,
          metadata: { tableNumber: existing.table_number, floorName: existing.floor_name },
        });

        return { id: tableId, deleted: !hasHistory, deactivated: hasHistory };
      });
    },

    async renameFloor({ actor, outletId, floorId, newName }) {
      const cleanName = newName.trim();
      return withTransaction(dbPool, async (client) => {
        const tables = await tablesRepo.listOutletTablesRaw(client, outletId);
        const targetSlug = slugifyFloor(floorId);
        const matching = tables.filter(
          (t) => slugifyFloor(t.floor_name) === targetSlug || t.floor_name.toLowerCase() === floorId.toLowerCase()
        );
        if (matching.length === 0) {
          throw notFound('Floor not found in this outlet.');
        }

        const conflictFloor = tables.find(
          (t) =>
            slugifyFloor(t.floor_name) !== targetSlug &&
            t.floor_name.toLowerCase() === cleanName.toLowerCase()
        );
        if (conflictFloor) {
          throw conflict('FLOOR_EXISTS', `A floor named "${cleanName}" already exists in this outlet.`);
        }

        const oldName = matching[0].floor_name;
        await tablesRepo.renameFloorTables(
          client,
          outletId,
          matching.map((t) => t.id),
          cleanName
        );

        await tablesRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'FLOOR_RENAMED',
          entityType: 'floor',
          entityId: outletId,
          metadata: { oldName, newName: cleanName },
        });

        return {
          id: slugifyFloor(cleanName),
          outletId,
          name: cleanName,
          tableCount: matching.length,
        };
      });
    },

    async deleteFloor({ actor, outletId, floorId }) {
      return withTransaction(dbPool, async (client) => {
        const tables = await tablesRepo.listOutletTablesRaw(client, outletId);
        const targetSlug = slugifyFloor(floorId);
        const matching = tables.filter(
          (t) => slugifyFloor(t.floor_name) === targetSlug || t.floor_name.toLowerCase() === floorId.toLowerCase()
        );
        if (matching.length === 0) {
          throw notFound('Floor not found in this outlet.');
        }

        const distinctFloors = new Set(tables.map((t) => slugifyFloor(t.floor_name)));
        if (distinctFloors.size <= 1) {
          throw conflict('LAST_FLOOR', 'Each outlet must keep at least one active dining floor.');
        }

        const occupied = matching.find((t) => t.has_open_order);
        if (occupied) {
          throw conflict(
            'TABLE_OCCUPIED',
            `Cannot remove floor while Table ${occupied.table_number} has an active order.`
          );
        }

        for (const t of matching) {
          if (t.has_history) {
            await tablesRepo.updateTable(client, t.id, { isActive: false });
          } else {
            await tablesRepo.deleteTableHard(client, t.id);
          }
        }

        await tablesRepo.writeAuditLog(client, {
          brandId: actor.brandId,
          outletId,
          actorUserId: actor.id,
          action: 'FLOOR_REMOVED',
          entityType: 'floor',
          entityId: outletId,
          metadata: { floorName: matching[0].floor_name },
        });

        return { removedFloor: matching[0].floor_name };
      });
    },
  };
}
