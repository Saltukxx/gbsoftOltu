import express, { Request, Response, NextFunction } from 'express';
import { body, query, param, validationResult } from 'express-validator';
import {
  Prisma,
  UserRole,
  WarehouseTransactionType,
  WarehouseItemCategory,
  WarehouseItemCondition,
} from '@prisma/client';
import { asyncHandler, createAppError } from '@/middleware/errorHandler';
import { AuthenticatedRequest, requireWarehouseAccess } from '@/middleware/auth';
import { sanitizeInput } from '@/middleware/sanitization';
import { logger } from '@/services/logger';
import { broadcastToRoles } from '@/services/websocket';
import prisma from '@/db';

const router: express.Router = express.Router();

// C4/C6: warehouse real-time events only go to these roles
export const WAREHOUSE_ROLES: UserRole[] = [UserRole.DEPO_KULLANICISI, UserRole.ADMIN, UserRole.PRESIDENT];
const emitWarehouse = (event: string, payload: unknown) => broadcastToRoles(WAREHOUSE_ROLES, event, payload);

const userSelect = { id: true, firstName: true, lastName: true, email: true } as const;
const transactionInclude = {
  user: { select: userSelect },
  assignedUser: { select: userSelect },
} satisfies Prisma.WarehouseTransactionInclude;

type Tx = Prisma.TransactionClient;

const checkValidation = (req: Request, res: Response, next: NextFunction) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }
  next();
};

/** Write an audit_logs row for a warehouse action (inside the same DB transaction). */
async function audit(
  tx: Tx | typeof prisma,
  req: AuthenticatedRequest,
  action: string,
  itemId: string,
  details: Record<string, unknown>
) {
  await tx.auditLog.create({
    data: {
      userId: req.user!.id,
      action,
      resource: `warehouse_item:${itemId}`,
      details: details as Prisma.InputJsonValue,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
    },
  });
}

// ---------------------------------------------------------------------------
// Pure helpers (unit tested)
// ---------------------------------------------------------------------------

export interface OutstandingInput {
  itemId: string;
  assignedUserId: string | null;
  type: WarehouseTransactionType;
  quantity: number;
}

/**
 * Net quantity each user still holds per item: CHECK_OUT minus CHECK_IN (both carrying
 * assignedUserId). Entries with net <= 0 are dropped.
 */
export function computeOutstanding(transactions: OutstandingInput[]): Array<{ userId: string; itemId: string; quantity: number }> {
  const net = new Map<string, number>();
  for (const t of transactions) {
    if (!t.assignedUserId) continue;
    const key = `${t.assignedUserId}|${t.itemId}`;
    if (t.type === WarehouseTransactionType.CHECK_OUT) net.set(key, (net.get(key) || 0) + t.quantity);
    else if (t.type === WarehouseTransactionType.CHECK_IN) net.set(key, (net.get(key) || 0) - t.quantity);
  }
  return Array.from(net.entries())
    .filter(([, q]) => q > 0)
    .map(([key, quantity]) => {
      const [userId, itemId] = key.split('|');
      return { userId, itemId, quantity };
    });
}

/**
 * SKU for the destination record of a partial transfer. `sku` is @unique, so each
 * location holds its own record: `${baseSku}@${location}`. The base SKU is the part
 * before the first '@', so moving stock back to the origin maps to the original SKU's
 * family rather than growing `A@x@y`.
 */
export function destinationSku(sourceSku: string | null, location: string): string | null {
  if (!sourceSku) return null;
  const base = sourceSku.split('@')[0];
  return `${base}@${location}`;
}

async function loadOutstanding(where: Prisma.WarehouseTransactionWhereInput) {
  const transactions = await prisma.warehouseTransaction.findMany({
    where: {
      ...where,
      assignedUserId: { not: null },
      type: { in: [WarehouseTransactionType.CHECK_OUT, WarehouseTransactionType.CHECK_IN] },
    },
    select: { itemId: true, assignedUserId: true, type: true, quantity: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const outstanding = computeOutstanding(transactions);
  if (outstanding.length === 0) return [];

  const lastCheckout = new Map<string, Date>();
  for (const t of transactions) {
    if (t.type === WarehouseTransactionType.CHECK_OUT) lastCheckout.set(`${t.assignedUserId}|${t.itemId}`, t.createdAt);
  }

  const [items, users] = await Promise.all([
    prisma.warehouseItem.findMany({ where: { id: { in: outstanding.map(o => o.itemId) } } }),
    prisma.user.findMany({
      where: { id: { in: outstanding.map(o => o.userId) } },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    }),
  ]);
  const itemById = new Map(items.map(i => [i.id, i]));
  const userById = new Map(users.map(u => [u.id, u]));

  return outstanding.map(o => ({
    itemId: o.itemId,
    item: itemById.get(o.itemId) ?? null,
    assignedUserId: o.userId,
    assignedUser: userById.get(o.userId) ?? null,
    quantity: o.quantity,
    lastCheckedOutAt: lastCheckout.get(`${o.userId}|${o.itemId}`) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Routes for any authenticated user (declared before the role guard)
// ---------------------------------------------------------------------------

/**
 * GET /api/warehouse/my-items
 * Items currently held by the requesting user (net checkouts minus checkins)
 */
router.get('/my-items', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const data = await loadOutstanding({ assignedUserId: req.user!.id });
  res.json({ success: true, data });
}));

// Everything below requires DEPO_KULLANICISI, ADMIN or PRESIDENT
router.use(requireWarehouseAccess);

/**
 * GET /api/warehouse/assignable-users (C4)
 */
router.get('/assignable-users', asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, firstName: true, lastName: true, role: true },
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
  });
  res.json({ success: true, data: users });
}));

/**
 * GET /api/warehouse/items
 */
router.get(
  '/items',
  [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
    query('search').optional().isString(),
    query('category').optional().isIn(Object.values(WarehouseItemCategory)),
    query('condition').optional().isIn(Object.values(WarehouseItemCondition)),
    query('location').optional().isString(),
    query('isActive').optional().isBoolean(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;
    const search = req.query.search as string;
    const category = req.query.category as WarehouseItemCategory | undefined;
    const condition = req.query.condition as WarehouseItemCondition | undefined;
    const location = req.query.location as string | undefined;
    const isActive = req.query.isActive !== undefined ? req.query.isActive === 'true' : undefined;

    const where: Prisma.WarehouseItemWhereInput = { deletedAt: null };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (category) where.category = category;
    if (condition) where.condition = condition;
    if (location) where.location = { contains: location, mode: 'insensitive' };
    if (isActive !== undefined) where.isActive = isActive;

    const [items, total] = await Promise.all([
      prisma.warehouseItem.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          transactions: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            include: transactionInclude,
          },
        },
      }),
      prisma.warehouseItem.count({ where }),
    ]);

    res.json({
      success: true,
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

/**
 * GET /api/warehouse/items/:id
 */
router.get(
  '/items/:id',
  [param('id').isUUID().withMessage('Invalid item ID')],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const item = await prisma.warehouseItem.findUnique({
      where: { id: req.params.id },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          include: transactionInclude,
        },
      },
    });

    if (!item || item.deletedAt) {
      throw createAppError('Warehouse item not found', 404);
    }

    res.json({ success: true, data: item });
  })
);

/**
 * POST /api/warehouse/items
 */
router.post(
  '/items',
  sanitizeInput,
  [
    body('name').trim().isLength({ min: 1, max: 255 }).withMessage('Name is required and must be less than 255 characters'),
    body('description').optional().isString(),
    body('category').isIn(Object.values(WarehouseItemCategory)).withMessage('Invalid category'),
    body('sku').optional({ nullable: true }).isString(),
    body('quantity').isInt({ min: 0 }).withMessage('Quantity must be a non-negative integer').toInt(),
    body('location').trim().isLength({ min: 1 }).withMessage('Location is required'),
    body('condition').optional().isIn(Object.values(WarehouseItemCondition)),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { name, description, category, sku, quantity, location, condition } = req.body;

    if (sku) {
      const existingItem = await prisma.warehouseItem.findUnique({ where: { sku } });
      if (existingItem) {
        throw createAppError('Item with this SKU already exists', 400);
      }
    }

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.warehouseItem.create({
        data: {
          name,
          description,
          category,
          sku: sku || null,
          quantity,
          location,
          condition: condition || WarehouseItemCondition.GOOD,
        },
      });
      await tx.warehouseTransaction.create({
        data: {
          itemId: created.id,
          type: WarehouseTransactionType.ADJUSTMENT,
          userId: req.user!.id,
          quantity,
          previousQuantity: 0,
          newQuantity: quantity,
          notes: 'Initial item creation',
        },
      });
      await audit(tx, req, 'WAREHOUSE_ITEM_CREATED', created.id, { itemName: created.name, category: created.category });
      return created;
    });

    emitWarehouse('warehouse:item:created', {
      type: 'warehouse_item_created',
      item,
      createdBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.status(201).json({
      success: true,
      message: 'Warehouse item created successfully',
      data: item,
    });
  })
);

/**
 * PATCH /api/warehouse/items/:id
 * Quantity is NOT editable here (use checkout/checkin/transfer/adjustment).
 */
router.patch(
  '/items/:id',
  sanitizeInput,
  [
    param('id').isUUID().withMessage('Invalid item ID'),
    body('name').optional().trim().isLength({ min: 1, max: 255 }),
    body('description').optional({ nullable: true }).isString(),
    body('category').optional().isIn(Object.values(WarehouseItemCategory)),
    body('sku').optional({ nullable: true }).isString(),
    body('location').optional().trim().isLength({ min: 1 }),
    body('condition').optional().isIn(Object.values(WarehouseItemCondition)),
    body('isActive').optional().isBoolean().toBoolean(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const item = await prisma.warehouseItem.findUnique({ where: { id: req.params.id } });
    if (!item || item.deletedAt) {
      throw createAppError('Warehouse item not found', 404);
    }

    if (req.body.sku && req.body.sku !== item.sku) {
      const existingItem = await prisma.warehouseItem.findUnique({ where: { sku: req.body.sku } });
      if (existingItem) {
        throw createAppError('Item with this SKU already exists', 400);
      }
    }

    const updateData: Prisma.WarehouseItemUpdateInput = {};
    if (req.body.name !== undefined) updateData.name = req.body.name;
    if (req.body.description !== undefined) updateData.description = req.body.description;
    if (req.body.category !== undefined) updateData.category = req.body.category;
    if (req.body.sku !== undefined) updateData.sku = req.body.sku || null;
    if (req.body.location !== undefined) updateData.location = req.body.location;
    if (req.body.condition !== undefined) updateData.condition = req.body.condition;
    if (req.body.isActive !== undefined) updateData.isActive = req.body.isActive;

    const updatedItem = await prisma.$transaction(async (tx) => {
      const updated = await tx.warehouseItem.update({ where: { id: req.params.id }, data: updateData });
      await audit(tx, req, 'WAREHOUSE_ITEM_UPDATED', updated.id, { changes: updateData });
      return updated;
    });

    emitWarehouse('warehouse:item:updated', {
      type: 'warehouse_item_updated',
      item: updatedItem,
      updatedBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      message: 'Warehouse item updated successfully',
      data: updatedItem,
    });
  })
);

/**
 * DELETE /api/warehouse/items/:id (soft delete)
 */
router.delete(
  '/items/:id',
  [param('id').isUUID().withMessage('Invalid item ID')],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const item = await prisma.warehouseItem.findUnique({ where: { id: req.params.id } });
    if (!item || item.deletedAt) {
      throw createAppError('Warehouse item not found', 404);
    }

    const deletedItem = await prisma.$transaction(async (tx) => {
      const deleted = await tx.warehouseItem.update({
        where: { id: req.params.id },
        data: { deletedAt: new Date(), isActive: false },
      });
      await audit(tx, req, 'WAREHOUSE_ITEM_DELETED', deleted.id, { itemName: deleted.name });
      return deleted;
    });

    emitWarehouse('warehouse:item:deleted', {
      type: 'warehouse_item_deleted',
      itemId: deletedItem.id,
      deletedBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({ success: true, message: 'Warehouse item deleted successfully' });
  })
);

/**
 * Atomically decrement stock: succeeds only if the item is live and has >= quantity.
 * Returns the updated item, or throws a 400/404 app error.
 */
async function decrementStock(tx: Tx, itemId: string, quantity: number) {
  const result = await tx.warehouseItem.updateMany({
    where: { id: itemId, deletedAt: null, isActive: true, quantity: { gte: quantity } },
    data: { quantity: { decrement: quantity } },
  });
  if (result.count === 0) {
    const item = await tx.warehouseItem.findUnique({ where: { id: itemId } });
    if (!item || item.deletedAt || !item.isActive) {
      throw createAppError('Warehouse item not found or inactive', 404);
    }
    throw createAppError(`Insufficient quantity. Available: ${item.quantity}`, 400);
  }
  return tx.warehouseItem.findUniqueOrThrow({ where: { id: itemId } });
}

/**
 * POST /api/warehouse/items/:id/checkout
 */
router.post(
  '/items/:id/checkout',
  sanitizeInput,
  [
    param('id').isUUID().withMessage('Invalid item ID'),
    body('assignedUserId').isUUID().withMessage('Assigned user ID is required'),
    body('quantity').isInt({ min: 1 }).withMessage('Quantity must be at least 1').toInt(),
    body('notes').optional().isString(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { assignedUserId, quantity, notes } = req.body;

    const assignedUser = await prisma.user.findUnique({ where: { id: assignedUserId } });
    if (!assignedUser || !assignedUser.isActive) {
      throw createAppError('Assigned user not found or inactive', 404);
    }

    const { updatedItem, transaction } = await prisma.$transaction(async (tx) => {
      const updated = await decrementStock(tx, req.params.id, quantity);
      const created = await tx.warehouseTransaction.create({
        data: {
          itemId: updated.id,
          type: WarehouseTransactionType.CHECK_OUT,
          userId: req.user!.id,
          assignedUserId,
          quantity,
          previousQuantity: updated.quantity + quantity,
          newQuantity: updated.quantity,
          notes: notes || `Checked out ${quantity} item(s)`,
        },
        include: transactionInclude,
      });
      await audit(tx, req, 'WAREHOUSE_CHECK_OUT', updated.id, { assignedUserId, quantity });
      return { updatedItem: updated, transaction: created };
    });

    emitWarehouse('warehouse:transaction:created', {
      type: 'warehouse_transaction_created',
      transaction,
      createdBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      message: 'Item checked out successfully',
      data: { item: updatedItem, transaction },
    });
  })
);

/**
 * POST /api/warehouse/items/:id/checkin
 * assignedUserId (optional) = the user returning the items; when given, the return
 * cannot exceed what that user still holds, and it reduces their outstanding count.
 */
router.post(
  '/items/:id/checkin',
  sanitizeInput,
  [
    param('id').isUUID().withMessage('Invalid item ID'),
    body('quantity').isInt({ min: 1 }).withMessage('Quantity must be at least 1').toInt(),
    body('assignedUserId').optional({ nullable: true, checkFalsy: true }).isUUID(),
    body('notes').optional().isString(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { quantity, notes } = req.body;
    const assignedUserId: string | undefined = req.body.assignedUserId || undefined;
    const itemId = req.params.id;

    const { updatedItem, transaction } = await prisma.$transaction(async (tx) => {
      if (assignedUserId) {
        const history = await tx.warehouseTransaction.findMany({
          where: {
            itemId,
            assignedUserId,
            type: { in: [WarehouseTransactionType.CHECK_OUT, WarehouseTransactionType.CHECK_IN] },
          },
          select: { itemId: true, assignedUserId: true, type: true, quantity: true },
        });
        const held = computeOutstanding(history)[0]?.quantity ?? 0;
        if (quantity > held) {
          throw createAppError(`User holds only ${held} of this item`, 400);
        }
      }

      const result = await tx.warehouseItem.updateMany({
        where: { id: itemId, deletedAt: null, isActive: true },
        data: { quantity: { increment: quantity } },
      });
      if (result.count === 0) {
        throw createAppError('Warehouse item not found or inactive', 404);
      }
      const updated = await tx.warehouseItem.findUniqueOrThrow({ where: { id: itemId } });
      const created = await tx.warehouseTransaction.create({
        data: {
          itemId,
          type: WarehouseTransactionType.CHECK_IN,
          userId: req.user!.id,
          assignedUserId: assignedUserId ?? null,
          quantity,
          previousQuantity: updated.quantity - quantity,
          newQuantity: updated.quantity,
          notes: notes || `Checked in ${quantity} item(s)`,
        },
        include: transactionInclude,
      });
      await audit(tx, req, 'WAREHOUSE_CHECK_IN', itemId, { quantity, assignedUserId: assignedUserId ?? null });
      return { updatedItem: updated, transaction: created };
    });

    emitWarehouse('warehouse:transaction:created', {
      type: 'warehouse_transaction_created',
      transaction,
      createdBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      message: 'Item checked in successfully',
      data: { item: updatedItem, transaction },
    });
  })
);

/**
 * POST /api/warehouse/items/:id/transfer
 * Partial (or full) transfer between locations. Each location keeps its own item record:
 * the source is decremented atomically and the destination record is found by
 * (name, category, location) — or created with sku `${baseSku}@${location}` (see destinationSku).
 * The source record is kept (possibly at quantity 0) so its history stays intact.
 */
router.post(
  '/items/:id/transfer',
  sanitizeInput,
  [
    param('id').isUUID().withMessage('Invalid item ID'),
    body('transferToLocation').trim().isLength({ min: 1 }).withMessage('Transfer location is required'),
    body('quantity').optional().isInt({ min: 1 }).toInt(),
    body('notes').optional().isString(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { transferToLocation, notes } = req.body;
    const sourceId = req.params.id;

    const result = await prisma.$transaction(async (tx) => {
      const source = await tx.warehouseItem.findUnique({ where: { id: sourceId } });
      if (!source || source.deletedAt || !source.isActive) {
        throw createAppError('Warehouse item not found or inactive', 404);
      }
      if (source.location === transferToLocation) {
        throw createAppError('Item is already at this location', 400);
      }
      const quantity: number = req.body.quantity || source.quantity;
      if (quantity < 1) {
        throw createAppError('Nothing to transfer', 400);
      }

      const updatedSource = await decrementStock(tx, sourceId, quantity);

      let destination = await tx.warehouseItem.findFirst({
        where: {
          id: { not: sourceId },
          name: source.name,
          category: source.category,
          location: transferToLocation,
          deletedAt: null,
        },
      });

      let destinationPrevious = 0;
      if (destination) {
        destinationPrevious = destination.quantity;
        destination = await tx.warehouseItem.update({
          where: { id: destination.id },
          data: { quantity: { increment: quantity }, isActive: true },
        });
      } else {
        let sku = destinationSku(source.sku, transferToLocation);
        if (sku && (await tx.warehouseItem.findUnique({ where: { sku } }))) {
          sku = null; // taken by a deleted/renamed record; keep destination without SKU
        }
        destination = await tx.warehouseItem.create({
          data: {
            name: source.name,
            description: source.description,
            category: source.category,
            sku,
            quantity,
            location: transferToLocation,
            condition: source.condition,
          },
        });
      }

      const sourceTx = await tx.warehouseTransaction.create({
        data: {
          itemId: sourceId,
          type: WarehouseTransactionType.TRANSFER,
          userId: req.user!.id,
          quantity,
          previousQuantity: updatedSource.quantity + quantity,
          newQuantity: updatedSource.quantity,
          transferToLocation,
          notes: notes || `Transferred ${quantity} item(s) to ${transferToLocation}`,
        },
        include: transactionInclude,
      });
      await tx.warehouseTransaction.create({
        data: {
          itemId: destination.id,
          type: WarehouseTransactionType.TRANSFER,
          userId: req.user!.id,
          quantity,
          previousQuantity: destinationPrevious,
          newQuantity: destination.quantity,
          transferToLocation,
          notes: `Received ${quantity} item(s) from ${source.location}`,
        },
      });
      await audit(tx, req, 'WAREHOUSE_TRANSFER', sourceId, {
        transferToLocation,
        quantity,
        destinationItemId: destination.id,
      });

      return { item: updatedSource, destinationItem: destination, transaction: sourceTx };
    });

    emitWarehouse('warehouse:transaction:created', {
      type: 'warehouse_transaction_created',
      transaction: result.transaction,
      createdBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      message: 'Item transferred successfully',
      data: result,
    });
  })
);

/**
 * POST /api/warehouse/items/:id/adjustment
 * Set an absolute quantity. Uses compare-and-set on the previous quantity, so a
 * concurrent change makes this request fail with 409 instead of silently overwriting it.
 */
router.post(
  '/items/:id/adjustment',
  sanitizeInput,
  [
    param('id').isUUID().withMessage('Invalid item ID'),
    body('newQuantity').isInt({ min: 0 }).withMessage('New quantity must be a non-negative integer').toInt(),
    body('notes').trim().isLength({ min: 1 }).withMessage('Notes are required for adjustments'),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { newQuantity, notes } = req.body;
    const itemId = req.params.id;

    const { updatedItem, transaction } = await prisma.$transaction(async (tx) => {
      const item = await tx.warehouseItem.findUnique({ where: { id: itemId } });
      if (!item || item.deletedAt || !item.isActive) {
        throw createAppError('Warehouse item not found or inactive', 404);
      }
      const previousQuantity = item.quantity;
      const result = await tx.warehouseItem.updateMany({
        where: { id: itemId, quantity: previousQuantity },
        data: { quantity: newQuantity },
      });
      if (result.count === 0) {
        throw createAppError('Item quantity changed concurrently, please retry', 409);
      }
      const updated = await tx.warehouseItem.findUniqueOrThrow({ where: { id: itemId } });
      const created = await tx.warehouseTransaction.create({
        data: {
          itemId,
          type: WarehouseTransactionType.ADJUSTMENT,
          userId: req.user!.id,
          quantity: Math.abs(newQuantity - previousQuantity),
          previousQuantity,
          newQuantity,
          notes,
        },
        include: transactionInclude,
      });
      await audit(tx, req, 'WAREHOUSE_ADJUSTMENT', itemId, { previousQuantity, newQuantity });
      return { updatedItem: updated, transaction: created };
    });

    emitWarehouse('warehouse:transaction:created', {
      type: 'warehouse_transaction_created',
      transaction,
      createdBy: req.user!.id,
      timestamp: new Date().toISOString(),
    });

    res.json({
      success: true,
      message: 'Quantity adjusted successfully',
      data: { item: updatedItem, transaction },
    });
  })
);

/**
 * GET /api/warehouse/transactions
 */
router.get(
  '/transactions',
  [
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
    query('itemId').optional().isUUID(),
    query('userId').optional().isUUID(),
    query('type').optional().isIn(Object.values(WarehouseTransactionType)),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
  ],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const where: Prisma.WarehouseTransactionWhereInput = {};
    if (req.query.itemId) where.itemId = req.query.itemId as string;
    if (req.query.userId) where.userId = req.query.userId as string;
    if (req.query.type) where.type = req.query.type as WarehouseTransactionType;
    if (req.query.startDate || req.query.endDate) {
      where.createdAt = {
        ...(req.query.startDate ? { gte: new Date(req.query.startDate as string) } : {}),
        ...(req.query.endDate ? { lte: new Date(req.query.endDate as string) } : {}),
      };
    }

    const [transactions, total] = await Promise.all([
      prisma.warehouseTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          item: { select: { id: true, name: true, sku: true, category: true } },
          ...transactionInclude,
        },
      }),
      prisma.warehouseTransaction.count({ where }),
    ]);

    res.json({
      success: true,
      data: transactions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  })
);

/**
 * GET /api/warehouse/transactions/:id
 */
router.get(
  '/transactions/:id',
  [param('id').isUUID().withMessage('Invalid transaction ID')],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const transaction = await prisma.warehouseTransaction.findUnique({
      where: { id: req.params.id },
      include: { item: true, ...transactionInclude },
    });

    if (!transaction) {
      throw createAppError('Transaction not found', 404);
    }

    res.json({ success: true, data: transaction });
  })
);

/**
 * GET /api/warehouse/assigned-items[?userId=]
 * Net outstanding items per user (checkouts minus checkins), for warehouse staff.
 */
router.get(
  '/assigned-items',
  [query('userId').optional().isUUID()],
  checkValidation,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const where: Prisma.WarehouseTransactionWhereInput = req.query.userId
      ? { assignedUserId: req.query.userId as string }
      : {};
    const data = await loadOutstanding(where);
    logger.debug('Warehouse outstanding items computed', { count: data.length });
    res.json({ success: true, data });
  })
);

export default router;
