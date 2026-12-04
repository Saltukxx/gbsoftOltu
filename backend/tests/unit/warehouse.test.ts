jest.mock('@/db', () => ({ __esModule: true, default: {} }));
jest.mock('@/services/redis', () => ({ redis: { get: jest.fn(), setex: jest.fn(), del: jest.fn(), on: jest.fn() } }));
jest.mock('@/services/websocket', () => ({ broadcastToRoles: jest.fn() }));

import { WarehouseTransactionType } from '@prisma/client';
import { computeOutstanding, destinationSku } from '@/routes/warehouse';

const t = (type: WarehouseTransactionType, assignedUserId: string | null, quantity: number, itemId = 'item-1') => ({
  itemId,
  assignedUserId,
  type,
  quantity,
});

describe('warehouse helpers', () => {
  it('computes net outstanding per user and item (checkouts minus checkins)', () => {
    const result = computeOutstanding([
      t(WarehouseTransactionType.CHECK_OUT, 'u1', 5),
      t(WarehouseTransactionType.CHECK_IN, 'u1', 2),
      t(WarehouseTransactionType.CHECK_OUT, 'u2', 1),
      t(WarehouseTransactionType.CHECK_IN, 'u2', 1),
      t(WarehouseTransactionType.CHECK_OUT, 'u1', 3, 'item-2'),
      t(WarehouseTransactionType.ADJUSTMENT, null, 100),
      t(WarehouseTransactionType.CHECK_IN, null, 4),
    ]);
    expect(result).toEqual(
      expect.arrayContaining([
        { userId: 'u1', itemId: 'item-1', quantity: 3 },
        { userId: 'u1', itemId: 'item-2', quantity: 3 },
      ])
    );
    expect(result).toHaveLength(2);
  });

  it('derives the destination SKU from the base SKU', () => {
    expect(destinationSku('WH-1', 'Depo B')).toBe('WH-1@Depo B');
    expect(destinationSku('WH-1@Depo A', 'Depo B')).toBe('WH-1@Depo B');
    expect(destinationSku(null, 'Depo B')).toBeNull();
  });
});
