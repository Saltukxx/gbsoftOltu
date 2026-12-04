jest.mock('@/db', () => ({ __esModule: true, default: {} }));
jest.mock('@/app', () => ({ io: { to: jest.fn(() => ({ emit: jest.fn() })) } }));
jest.mock('@/services/redis', () => ({ redis: { get: jest.fn(), setex: jest.fn(), del: jest.fn(), on: jest.fn() } }));
jest.mock('@/services/fileStorage', () => ({ saveAudioFile: jest.fn(), getAudioFile: jest.fn() }));

import { conversationWhere } from '@/routes/messages';

describe('messages conversation scoping', () => {
  it('only matches messages between the requesting user and the other user', () => {
    const where = conversationWhere('me', 'other');
    expect(where).toEqual({
      deletedAt: null,
      OR: [
        { senderId: 'me', receiverId: 'other' },
        { senderId: 'other', receiverId: 'me' },
      ],
    });
  });

  it('a third party cannot read a thread between two other users', () => {
    // Requesting user "eve" asking for withUserId=alice only ever sees eve<->alice messages
    const where = conversationWhere('eve', 'alice') as any;
    for (const clause of where.OR) {
      expect([clause.senderId, clause.receiverId]).toContain('eve');
    }
  });
});
