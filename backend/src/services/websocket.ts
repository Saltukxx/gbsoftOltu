import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { UserRole } from '@prisma/client';
import { logger } from '@/services/logger';
import { redis } from '@/services/redis';
import { getTrustProxySetting } from '@/utils/envValidation';
import prisma from '@/db';

// Socket.IO server instance, set by initializeWebSocket
let ioInstance: Server | null = null;

// Roles allowed to subscribe to live vehicle rooms (OPERATOR and above)
const VEHICLE_ROOM_ROLES: string[] = [
  UserRole.OPERATOR,
  UserRole.SUPERVISOR,
  UserRole.ADMIN,
  UserRole.PRESIDENT,
];
const MAX_VEHICLE_SUBSCRIPTIONS = 200;

/**
 * Resolve the client IP of a socket. X-Forwarded-For / X-Real-IP are only
 * honoured when TRUST_PROXY is configured (same setting as app 'trust proxy').
 */
const getClientIP = (socket: Socket): string => {
  if (getTrustProxySetting()) {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    const value = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
    if (value) {
      // The last entry is the address seen by our own (trusted) proxy
      const parts = value.split(',').map(p => p.trim()).filter(Boolean);
      if (parts.length > 0) {
        return parts[parts.length - 1];
      }
    }
    const realIp = socket.handshake.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp) {
      return realIp;
    }
  }
  return socket.handshake.address || socket.conn.remoteAddress || 'unknown';
};

const isValidRoomId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);

interface AuthenticatedSocket extends Socket {
  userId?: string;
  userRole?: string;
  sessionId?: string;
  lastActivity?: number;
}

interface ConnectionRateLimit {
  [ip: string]: {
    connections: number;
    firstConnection: number;
  };
}

// WebSocket rate limiting
const connectionLimits: ConnectionRateLimit = {};
const CONNECTIONS_PER_IP = 10; // Max 10 concurrent connections per IP
const RATE_LIMIT_WINDOW = 60000; // 1 minute window

// Clean up rate limiting data every 5 minutes
setInterval(() => {
  const now = Date.now();
  Object.keys(connectionLimits).forEach(ip => {
    if (now - connectionLimits[ip].firstConnection > RATE_LIMIT_WINDOW) {
      delete connectionLimits[ip];
    }
  });
}, 5 * 60 * 1000);

export const initializeWebSocket = (io: Server) => {
  ioInstance = io;

  // Connection rate limiting middleware
  io.use((socket, next) => {
    const clientIP = getClientIP(socket);
    
    if (!connectionLimits[clientIP]) {
      connectionLimits[clientIP] = {
        connections: 0,
        firstConnection: Date.now()
      };
    }
    
    connectionLimits[clientIP].connections++;
    
    if (connectionLimits[clientIP].connections > CONNECTIONS_PER_IP) {
      logger.warn('WebSocket connection rate limit exceeded', { ip: clientIP });
      return next(new Error('Connection rate limit exceeded'));
    }
    
    socket.on('disconnect', () => {
      if (connectionLimits[clientIP]) {
        connectionLimits[clientIP].connections--;
        if (connectionLimits[clientIP].connections <= 0) {
          delete connectionLimits[clientIP];
        }
      }
    });
    
    next();
  });

  // Authentication middleware for WebSocket
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
      
      if (!token) {
        return next(new Error('Authentication required'));
      }

      // Verify JWT token
      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
      
      // Validate token type
      if (decoded.type !== 'access') {
        return next(new Error('Invalid token type'));
      }

      // Check if token is revoked
      const isRevoked = await redis.get(`revoked_token:${crypto.createHash('sha256').update(token).digest('hex')}`);
      if (isRevoked) {
        return next(new Error('Token has been revoked'));
      }

      // Check session validity (revoked on logout)
      if (await redis.get(`revoked_session:${decoded.sessionId}`)) {
        return next(new Error('Session invalid or expired'));
      }
      const sessionData = await redis.get(`refresh_token:${decoded.sessionId}`);
      if (!sessionData) {
        return next(new Error('Session invalid or expired'));
      }

      // Validate user and token version
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: { id: true, role: true, isActive: true, tokenVersion: true },
      });

      if (!user || !user.isActive) {
        return next(new Error('Invalid token or user not active'));
      }

      // Check token version
      if (user.tokenVersion !== decoded.tokenVersion) {
        return next(new Error('Token version mismatch'));
      }

      // Set authenticated user data on socket
      socket.userId = user.id;
      socket.userRole = user.role;
      socket.sessionId = decoded.sessionId;
      socket.lastActivity = Date.now();
      
      logger.info(`WebSocket authenticated: ${user.id}`, {
        socketId: socket.id,
        role: user.role,
        sessionId: decoded.sessionId,
      });

      next();
    } catch (error) {
      logger.error('WebSocket authentication error:', error);
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    logger.info(`WebSocket connected: ${socket.userId}`, {
      socketId: socket.id,
    });

    // Join user to their personal room
    socket.join(`user:${socket.userId}`);

    // Join role-based rooms
    if (socket.userRole) {
      socket.join(`role:${socket.userRole.toLowerCase()}`);
    }

    // Handle shift plan updates (any authenticated user may view shifts)
    socket.on('shift:subscribe', () => {
      if (!socket.userId) return;
      socket.join('shifts:updates');
      logger.debug(`User ${socket.userId} subscribed to shift updates`);
    });

    socket.on('shift:unsubscribe', () => {
      socket.leave('shifts:updates');
      logger.debug(`User ${socket.userId} unsubscribed from shift updates`);
    });

    // Handle vehicle tracking (OPERATOR and above only)
    socket.on('vehicle:subscribe', (vehicleIds: unknown) => {
      if (!socket.userId || !socket.userRole || !VEHICLE_ROOM_ROLES.includes(socket.userRole)) {
        logger.warn('Unauthorized vehicle room subscription attempt', {
          userId: socket.userId,
          role: socket.userRole,
        });
        socket.emit('error', { message: 'Araç takibi için yetkiniz yok', code: 'FORBIDDEN' });
        return;
      }
      if (!Array.isArray(vehicleIds)) return;
      const ids = vehicleIds.filter(isValidRoomId).slice(0, MAX_VEHICLE_SUBSCRIPTIONS);
      ids.forEach(vehicleId => {
        socket.join(`vehicle:${vehicleId}`);
      });
      logger.debug(`User ${socket.userId} subscribed to vehicles: ${ids.join(', ')}`);
    });

    socket.on('vehicle:unsubscribe', (vehicleIds: unknown) => {
      if (!Array.isArray(vehicleIds)) return;
      vehicleIds.filter(isValidRoomId).forEach(vehicleId => {
        socket.leave(`vehicle:${vehicleId}`);
      });
      logger.debug(`User ${socket.userId} unsubscribed from vehicles`);
    });

    // Handle voice messages
    socket.on('message:subscribe', () => {
      if (!socket.userId) return;
      socket.join('messages:updates');
      logger.debug(`User ${socket.userId} subscribed to message updates`);
    });

    socket.on('message:typing', (data: { receiverId?: unknown }) => {
      if (!data || !isValidRoomId(data.receiverId)) return;
      io.to(`user:${data.receiverId}`).emit('message:typing', {
        senderId: socket.userId,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('message:stop-typing', (data: { receiverId?: unknown }) => {
      if (!data || !isValidRoomId(data.receiverId)) return;
      io.to(`user:${data.receiverId}`).emit('message:stop-typing', {
        senderId: socket.userId,
        timestamp: new Date().toISOString(),
      });
    });

    // Handle task updates
    socket.on('task:subscribe', () => {
      if (!socket.userId) return;
      socket.join('tasks:updates');
      logger.debug(`User ${socket.userId} subscribed to task updates`);
    });

    socket.on('task:unsubscribe', () => {
      socket.leave('tasks:updates');
      logger.debug(`User ${socket.userId} unsubscribed from task updates`);
    });

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      logger.info(`WebSocket disconnected: ${socket.userId}`, {
        socketId: socket.id,
        reason,
      });
    });

    // Send welcome message
    socket.emit('connected', {
      message: 'WebSocket connection established',
      userId: socket.userId,
      timestamp: new Date().toISOString(),
    });
  });

  return io;
};

/**
 * Broadcast an event to every connected user having one of the given roles.
 * Emits to rooms `role:<role lowercase>`.
 */
export const broadcastToRoles = (roles: UserRole[], event: string, payload: unknown): void => {
  if (!ioInstance) {
    logger.warn('broadcastToRoles called before WebSocket initialization', { event });
    return;
  }
  const rooms = Array.from(new Set(roles.map(role => `role:${String(role).toLowerCase()}`)));
  if (rooms.length === 0) return;
  ioInstance.to(rooms).emit(event, payload);
};

// Helper functions to broadcast updates
export const broadcastVehicleLocation = (io: Server, vehicleId: string, locationData: any) => {
  io.to(`vehicle:${vehicleId}`).emit('vehicle:location', {
    type: 'location_update',
    vehicleId,
    data: locationData,
    timestamp: new Date().toISOString(),
  });
};

export const broadcastTelemetryAlert = (io: Server, vehicleId: string, alertData: any) => {
  const payload = {
    type: 'telemetry_alert',
    vehicleId,
    data: alertData,
    timestamp: new Date().toISOString(),
  };

  // Single emit to role rooms and vehicle subscribers (Socket.IO de-duplicates
  // sockets that are in several of these rooms)
  io.to(['role:president', 'role:admin', 'role:supervisor', `vehicle:${vehicleId}`])
    .emit('telemetry:alert', payload);
};
