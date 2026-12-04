import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { body, query, param, validationResult } from 'express-validator';
import { MessagePriority, MessageStatus, Prisma } from '@prisma/client';
import { asyncHandler, createAppError } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import { sanitizeMessageInput } from '@/middleware/sanitization';
import { logger } from '@/services/logger';
import { saveAudioFile, getAudioFile } from '@/services/fileStorage';
import { resolveAudioFileType } from '@/utils/audioMime';
import { io } from '@/app';
import prisma from '@/db';

const router: express.Router = express.Router();

const userSelect = { id: true, firstName: true, lastName: true, role: true } as const;
const messageInclude = {
  sender: { select: userSelect },
  receiver: { select: userSelect },
} satisfies Prisma.MessageInclude;

type MessageWithUsers = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.fieldname !== 'audioFile') {
      cb(new Error('Unexpected field'));
    } else if (file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error('Only audio files are allowed'));
    }
  },
});

/** Runs express-validator chains' results; responds 400 when invalid. */
const checkValidation = (req: Request, res: Response, next: NextFunction) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }
  next();
};

/**
 * Where-clause for messages between `userId` and `otherUserId` only.
 * Always scoped to the requesting user, so a caller can never read other people's threads.
 */
export function conversationWhere(userId: string, otherUserId: string): Prisma.MessageWhereInput {
  return {
    deletedAt: null,
    OR: [
      { senderId: userId, receiverId: otherUserId },
      { senderId: otherUserId, receiverId: userId },
    ],
  };
}

function serializeMessage(message: MessageWithUsers) {
  return {
    ...message,
    type: message.audioPath ? 'VOICE' : 'TEXT',
    audioUrl: message.audioPath ? `/api/messages/${message.id}/audio` : undefined,
    timestamp: message.createdAt,
    readBy: message.isRead && message.readAt ? [message.receiverId] : [],
  };
}

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/mp4',
  webm: 'audio/webm',
};

// Contacts the current user can message (C3): active users except self
router.get('/contacts', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const contacts = await prisma.user.findMany({
    where: { isActive: true, id: { not: req.user!.id } },
    select: userSelect,
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
  });
  res.json({ success: true, data: contacts });
}));

// Conversations for current user (C3): conversationId = the other user's id
router.get('/conversations', [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('offset').optional().isInt({ min: 0 }).withMessage('Offset must be non-negative'),
], checkValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const limit = parseInt(req.query.limit as string) || 50;
  const offset = parseInt(req.query.offset as string) || 0;

  const [messages, unreadGroups] = await Promise.all([
    prisma.message.findMany({
      where: {
        deletedAt: null,
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: 1000, // recent window used to find the latest message per conversation
    }),
    prisma.message.groupBy({
      by: ['senderId'],
      where: { receiverId: userId, isRead: false, deletedAt: null },
      _count: { _all: true },
    }),
  ]);

  const unreadBySender = new Map(unreadGroups.map(g => [g.senderId, g._count._all]));

  const conversationsMap = new Map<string, {
    conversationId: string;
    otherUser: { id: string; firstName: string; lastName: string; role: string };
    lastMessage: ReturnType<typeof serializeMessage>;
    unreadCount: number;
  }>();

  for (const message of messages) {
    const otherUser = message.senderId === userId ? message.receiver : message.sender;
    if (!otherUser || conversationsMap.has(otherUser.id)) continue; // ordered desc: first = latest
    conversationsMap.set(otherUser.id, {
      conversationId: otherUser.id,
      otherUser,
      lastMessage: serializeMessage(message),
      unreadCount: unreadBySender.get(otherUser.id) || 0,
    });
  }

  const all = Array.from(conversationsMap.values());
  const total = all.length;

  res.json({
    success: true,
    data: all.slice(offset, offset + limit),
    pagination: {
      total,
      limit,
      offset,
      hasMore: offset + limit < total,
    },
  });
}));

// Messages of current user. With withUserId (alias conversationId): only the thread with that user.
router.get('/', [
  query('type').optional().isIn(['inbox', 'sent', 'all']),
  query('unread').optional().isBoolean(),
  query('withUserId').optional().isUUID().withMessage('withUserId must be a UUID'),
  query('conversationId').optional().isUUID().withMessage('conversationId must be a UUID'),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('offset').optional().isInt({ min: 0 }),
  query('page').optional().isInt({ min: 1 }),
], checkValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const type = (req.query.type as string) || 'all';
  const unread = req.query.unread === 'true';
  const withUserId = (req.query.withUserId || req.query.conversationId) as string | undefined;
  const limit = parseInt(req.query.limit as string) || 50;
  const page = parseInt(req.query.page as string) || 0;
  const offset = page > 0 ? (page - 1) * limit : parseInt(req.query.offset as string) || 0;

  let where: Prisma.MessageWhereInput;
  if (withUserId) {
    where = conversationWhere(userId, withUserId);
  } else if (type === 'inbox') {
    where = { deletedAt: null, receiverId: userId };
  } else if (type === 'sent') {
    where = { deletedAt: null, senderId: userId };
  } else {
    where = { deletedAt: null, OR: [{ receiverId: userId }, { senderId: userId }] };
  }

  if (unread) {
    // Only messages received by the current user can be unread for them
    where = { AND: [where, { receiverId: userId, isRead: false }] };
  }

  const [messages, total] = await Promise.all([
    prisma.message.findMany({
      where,
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.message.count({ where }),
  ]);

  res.json({
    success: true,
    data: {
      messages: messages.map(serializeMessage),
      pagination: {
        total,
        limit,
        offset,
        page: Math.floor(offset / limit) + 1,
        hasMore: total > offset + limit,
      },
    },
  });
}));

// Send a new message (JSON text or multipart with audioFile). receiverId is required (C3).
const sendMessageValidators = [
  body('receiverId').optional().isUUID().withMessage('receiverId must be a UUID'),
  body('conversationId').optional().isUUID().withMessage('conversationId must be a UUID'),
  body('priority').optional().isIn(Object.values(MessagePriority)),
  body('type').optional().isIn(['TEXT', 'VOICE']),
  body('content').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('duration').optional({ nullable: true, checkFalsy: true }).isInt({ min: 0, max: 600 }),
];

const sendMessageHandler = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  // conversationId is the other user's id, so it is accepted as an alias of receiverId
  const receiverId: string | undefined = req.body.receiverId || req.body.conversationId;
  const { content, priority = 'NORMAL', duration } = req.body;
  const senderId = req.user!.id;
  const audioFile = req.file;
  const type: 'TEXT' | 'VOICE' = audioFile || req.body.type === 'VOICE' ? 'VOICE' : 'TEXT';

  if (!receiverId) {
    return res.status(400).json({ success: false, error: 'receiverId is required' });
  }
  if (receiverId === senderId) {
    return res.status(400).json({ success: false, error: 'Cannot send a message to yourself' });
  }
  if (type === 'VOICE' && !audioFile) {
    return res.status(400).json({ success: false, error: 'Audio file is required for voice messages' });
  }
  if (type === 'TEXT' && (!content || !String(content).trim())) {
    return res.status(400).json({ success: false, error: 'Content is required for text messages' });
  }

  const receiver = await prisma.user.findUnique({
    where: { id: receiverId },
    select: { id: true, isActive: true },
  });
  if (!receiver || !receiver.isActive) {
    throw createAppError('Receiver not found or inactive', 400);
  }

  let audioPath: string | null = null;
  if (audioFile) {
    let ext: string;
    try {
      ext = resolveAudioFileType(audioFile.originalname, audioFile.mimetype).ext;
    } catch (error) {
      return res.status(400).json({ success: false, error: (error as Error).message });
    }
    const { path: savedPath } = await saveAudioFile(
      audioFile.buffer,
      `${senderId}_${receiverId}.${ext}`,
      audioFile.mimetype
    );
    audioPath = savedPath;
    logger.info('Audio file uploaded', {
      size: audioFile.size,
      mimetype: audioFile.mimetype,
      storagePath: audioPath,
    });
  }

  const parsedDuration = duration !== undefined && duration !== '' ? parseInt(duration, 10) : NaN;

  const message = await prisma.message.create({
    data: {
      senderId,
      receiverId,
      content: type === 'VOICE' ? (content && String(content).trim()) || '[Voice Message]' : content,
      audioPath,
      duration: Number.isFinite(parsedDuration) ? parsedDuration : null,
      priority: priority as MessagePriority,
      status: MessageStatus.SENT,
    },
    include: messageInclude,
  });

  const wsMessage = serializeMessage(message);

  // C3: message:new payload {type:'new_message', message, timestamp}; message has sender + receiverId
  io.to(`user:${receiverId}`).emit('message:new', {
    type: 'new_message',
    message: wsMessage,
    timestamp: new Date().toISOString(),
  });
  io.to(`user:${senderId}`).emit('message:sent', {
    type: 'message_sent',
    message: wsMessage,
    timestamp: new Date().toISOString(),
  });

  logger.info(`${type} message sent from ${senderId} to ${receiverId}`, {
    messageId: message.id,
    priority,
    hasAudio: !!audioPath,
  });

  res.status(201).json({
    success: true,
    message: 'Message sent successfully',
    data: wsMessage,
  });
});

router.post('/', upload.single('audioFile'), sanitizeMessageInput, sendMessageValidators, checkValidation, sendMessageHandler);

// Alias of the multipart send for voice messages
router.post(
  '/audio',
  upload.single('audioFile'),
  sanitizeMessageInput,
  (req: Request, _res: Response, next: NextFunction) => {
    req.body = { ...(req.body || {}), type: 'VOICE' };
    next();
  },
  sendMessageValidators,
  checkValidation,
  sendMessageHandler
);

// Serve audio file: stream local file or 302 to a presigned S3 URL
router.get('/:id/audio', [
  param('id').isUUID(),
], checkValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const message = await prisma.message.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, audioPath: true, senderId: true, receiverId: true },
  });

  if (!message) {
    throw createAppError('Message not found', 404);
  }
  if (message.senderId !== userId && message.receiverId !== userId) {
    throw createAppError('Not authorized to access this audio file', 403);
  }
  if (!message.audioPath) {
    throw createAppError('No audio file associated with this message', 404);
  }

  const { exists, fullPath } = await getAudioFile(message.audioPath);
  if (!exists) {
    throw createAppError('Audio file not found in storage', 404);
  }

  if (/^https?:\/\//i.test(fullPath)) {
    return res.redirect(302, fullPath);
  }

  const ext = message.audioPath.split('.').pop()?.toLowerCase() || '';
  res.setHeader('Content-Type', AUDIO_CONTENT_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(fullPath);
}));

// Mark message as read (PATCH and PUT)
const markAsReadHandler = asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const message = await prisma.message.findFirst({ where: { id, deletedAt: null } });
  if (!message) {
    throw createAppError('Message not found', 404);
  }
  if (message.receiverId !== userId) {
    throw createAppError('Not authorized to mark this message as read', 403);
  }

  const updatedMessage = await prisma.message.update({
    where: { id },
    data: {
      isRead: true,
      readAt: message.readAt ?? new Date(),
      status: MessageStatus.READ,
    },
  });

  res.json({
    success: true,
    message: 'Message marked as read',
    data: updatedMessage,
  });
});

router.patch('/:id/read', [param('id').isUUID()], checkValidation, markAsReadHandler);
router.put('/:id/read', [param('id').isUUID()], checkValidation, markAsReadHandler);

// Delete message (soft delete: row and audio file are kept, lists exclude deletedAt != null)
router.delete('/:id', [
  param('id').isUUID(),
], checkValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const message = await prisma.message.findFirst({ where: { id, deletedAt: null } });
  if (!message) {
    throw createAppError('Message not found', 404);
  }
  if (message.senderId !== userId && message.receiverId !== userId) {
    throw createAppError('Not authorized to delete this message', 403);
  }

  await prisma.message.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  logger.info(`Message deleted: ${id}`, { userId });

  res.json({
    success: true,
    message: 'Message deleted successfully',
  });
}));

export default router;
