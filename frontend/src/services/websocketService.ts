import { io, Socket } from 'socket.io-client'
import type { WebSocketMessage } from '@/types'
import { useAuthStore } from '@/stores/authStore'

type Handler = (data: any) => void

/**
 * Socket.io wrapper.
 *
 * Page effects can run before AppContent calls connect(), so every handler and
 * room subscription is kept in a registry and (re)attached when the socket is
 * created and on every (re)connect. Reconnection relies on socket.io's built-in
 * mechanism; a manual disconnect (logout) does not reconnect.
 */
class WebSocketService {
  private socket: Socket | null = null
  // event -> handlers registered by the app
  private handlers: Map<string, Set<Handler>> = new Map()
  // Room subscriptions to replay on (re)connect
  private shiftsSubscribed = 0
  private messagesSubscribed = 0
  private vehicleSubscriptions: Map<string, number> = new Map()
  // Arbitrary "subscribe" emits that must be replayed on reconnect (e.g. task:subscribe)
  private persistentEmits: Map<string, number> = new Map()

  connect() {
    const token = useAuthStore.getState().accessToken

    if (!token) {
      console.warn('No auth token available for WebSocket connection')
      return
    }

    if (this.socket) {
      // Already created: update the token for future reconnects and make sure it is connected
      this.socket.auth = { token }
      if (!this.socket.connected) this.socket.connect()
      return
    }

    // Empty => same origin (Vite proxies /socket.io in dev)
    const wsUrl = import.meta.env.VITE_WS_URL || import.meta.env.VITE_API_URL || undefined

    const socket = io(wsUrl as string, {
      // Use a function so reconnects pick up refreshed access tokens
      auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30000,
    })
    this.socket = socket

    socket.on('connect', () => {
      console.log('WebSocket connected')
      this.replaySubscriptions()
    })

    socket.on('disconnect', (reason) => {
      console.log('WebSocket disconnected:', reason)
      // 'io server disconnect' is not retried automatically by socket.io
      if (reason === 'io server disconnect' && useAuthStore.getState().accessToken) {
        socket.connect()
      }
    })

    socket.on('connect_error', (error) => {
      console.warn('WebSocket connection error:', error.message)
    })

    // Attach all handlers registered before the socket existed
    this.handlers.forEach((set, event) => {
      set.forEach((handler) => socket.on(event, handler))
    })
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners()
      this.socket.disconnect()
      this.socket = null
    }
  }

  private replaySubscriptions() {
    if (!this.socket) return
    if (this.shiftsSubscribed > 0) this.socket.emit('shift:subscribe')
    if (this.messagesSubscribed > 0) this.socket.emit('message:subscribe')
    const vehicleIds = Array.from(this.vehicleSubscriptions.keys())
    if (vehicleIds.length > 0) this.socket.emit('vehicle:subscribe', vehicleIds)
    this.persistentEmits.forEach((_count, event) => this.socket?.emit(event))
  }

  // Generic event listeners
  on(event: string, callback: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set())
    const set = this.handlers.get(event)!
    if (set.has(callback)) return
    set.add(callback)
    this.socket?.on(event, callback)
  }

  off(event: string, callback?: Handler) {
    const set = this.handlers.get(event)
    if (!set) return
    const toRemove = callback ? [callback] : Array.from(set)
    toRemove.forEach((handler) => {
      set.delete(handler)
      this.socket?.off(event, handler)
    })
    if (set.size === 0) this.handlers.delete(event)
  }

  emit(event: string, data?: any) {
    this.socket?.emit(event, data)
  }

  /** Emit now and replay on every reconnect until `removePersistentEmit` is called. */
  addPersistentEmit(event: string) {
    this.persistentEmits.set(event, (this.persistentEmits.get(event) || 0) + 1)
    this.socket?.emit(event)
  }

  removePersistentEmit(event: string, unsubscribeEvent?: string) {
    const count = (this.persistentEmits.get(event) || 0) - 1
    if (count <= 0) {
      this.persistentEmits.delete(event)
      if (unsubscribeEvent) this.socket?.emit(unsubscribeEvent)
    } else {
      this.persistentEmits.set(event, count)
    }
  }

  // Shift updates
  subscribeToShifts() {
    this.shiftsSubscribed++
    this.socket?.emit('shift:subscribe')
  }

  unsubscribeFromShifts() {
    this.shiftsSubscribed = Math.max(0, this.shiftsSubscribed - 1)
    if (this.shiftsSubscribed === 0) this.socket?.emit('shift:unsubscribe')
  }

  onShiftUpdate(callback: (data: WebSocketMessage) => void) {
    this.on('shift:updated', callback)
    this.on('shift:bulk-updated', callback)
  }

  offShiftUpdate(callback?: (data: WebSocketMessage) => void) {
    this.off('shift:updated', callback)
    this.off('shift:bulk-updated', callback)
  }

  // Vehicle updates
  subscribeToVehicles(vehicleIds: string[]) {
    vehicleIds.forEach((id) => {
      this.vehicleSubscriptions.set(id, (this.vehicleSubscriptions.get(id) || 0) + 1)
    })
    if (vehicleIds.length > 0) this.socket?.emit('vehicle:subscribe', vehicleIds)
  }

  unsubscribeFromVehicles(vehicleIds: string[]) {
    const released: string[] = []
    vehicleIds.forEach((id) => {
      const count = (this.vehicleSubscriptions.get(id) || 0) - 1
      if (count <= 0) {
        this.vehicleSubscriptions.delete(id)
        released.push(id)
      } else {
        this.vehicleSubscriptions.set(id, count)
      }
    })
    if (released.length > 0) this.socket?.emit('vehicle:unsubscribe', released)
  }

  onVehicleLocation(callback: (data: WebSocketMessage) => void) {
    this.on('vehicle:location', callback)
  }

  onTelemetryAlert(callback: (data: WebSocketMessage) => void) {
    this.on('telemetry:alert', callback)
  }

  // Messages
  subscribeToMessages() {
    this.messagesSubscribed++
    this.socket?.emit('message:subscribe')
  }

  unsubscribeFromMessages() {
    this.messagesSubscribed = Math.max(0, this.messagesSubscribed - 1)
  }

  onNewMessage(callback: (data: WebSocketMessage) => void) {
    this.on('message:new', callback)
  }

  offNewMessage(callback: (data: WebSocketMessage) => void) {
    this.off('message:new', callback)
  }

  // Typing indicators for messages
  startTyping(receiverId: string) {
    this.socket?.emit('message:typing', { receiverId })
  }

  stopTyping(receiverId: string) {
    this.socket?.emit('message:stop-typing', { receiverId })
  }

  onTyping(callback: (data: { senderId: string; timestamp: string }) => void) {
    this.on('message:typing', callback)
  }

  onStopTyping(callback: (data: { senderId: string; timestamp: string }) => void) {
    this.on('message:stop-typing', callback)
  }

  isConnected(): boolean {
    return this.socket?.connected || false
  }
}

export const websocketService = new WebSocketService()
