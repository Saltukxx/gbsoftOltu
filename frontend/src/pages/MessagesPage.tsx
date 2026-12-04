import { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/services/api'
import { websocketService } from '@/services/websocketService'
import { useAuthStore } from '@/stores/authStore'
import { Mic, Square, Play, Pause, Send, Search, Plus, X, ArrowLeft, RotateCw, WifiOff } from 'lucide-react'
import clsx from 'clsx'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { RoleGuard } from '@/components/guards/RoleGuard'
import { LoadingSpinner, PageLoading } from '@/components/ui/LoadingStates'
import { useToast, useNetworkStatus } from '@/components/ui/Toast'
import { EmptyLine, PageHeader, Stamp } from '@/components/ui/Coupon'
import { CouponDialog } from '@/components/tasks/CouponDialog'
import { MessageSlip } from '@/components/messages/MessageSlip'
import { formatDuration, formatMessageTime, roleLabel } from '@/components/messages/messageFormat'
import type { Message } from '@/types'
import { ROUTE_ROLES } from '@/utils/roleAccess'
import { getErrorMessage } from '@/utils/errors'

interface Contact {
  id: string
  firstName: string
  lastName: string
  role?: string
}

// C3: conversationId is the other user's id
interface Conversation {
  conversationId: string
  otherUser: Contact
  lastMessage?: Message
  unreadCount: number
}

const extensionForMime = (mime: string) => {
  if (mime.includes('webm')) return 'webm'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('mp4') || mime.includes('aac')) return 'm4a'
  if (mime.includes('mpeg')) return 'mp3'
  return 'wav'
}

interface AudioRecording {
  blob: Blob
  url: string
  duration: number
}

function MessagesPageContent() {
  // Selected conversation = id of the other user (C3)
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null)
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)
  const [newMessage, setNewMessage] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [audioRecording, setAudioRecording] = useState<AudioRecording | null>(null)
  const [playingAudio, setPlayingAudio] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [messageFilter, setMessageFilter] = useState<'all' | 'unread' | 'urgent'>('all')
  const [showUserSelector, setShowUserSelector] = useState(false)
  const [userSearchTerm, setUserSearchTerm] = useState('')
  const [showConversations, setShowConversations] = useState(true)
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map())
  const audioObjectUrlsRef = useRef<Map<string, string>>(new Map())
  const recordingStartRef = useRef<number>(0)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  
  const { user } = useAuthStore()
  const queryClient = useQueryClient()
  const toast = useToast()
  const { isOnline } = useNetworkStatus()

  // Fetch conversations - optimized
  const { data: conversationsResponse, isLoading, error } = useQuery({
    queryKey: ['conversations'],
    queryFn: async () => {
      try {
        return await apiClient.get<{ success: boolean; data: Conversation[] }>('/api/messages/conversations')
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: isOnline,
    refetchInterval: isOnline ? 60000 : false, // Reduced to 60 seconds
    refetchOnWindowFocus: false,
    staleTime: 30000, // Consider data fresh for 30 seconds
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 2
    },
    meta: { errorTitle: 'Konuşmalar alınamadı' },
  })

  const conversations = conversationsResponse?.data

  // Contacts for starting new conversations (any authenticated user, C3)
  const { data: contactsResponse, isLoading: isLoadingContacts } = useQuery({
    queryKey: ['message-contacts'],
    queryFn: () => apiClient.get<{ success: boolean; data: Contact[] }>('/api/messages/contacts'),
    enabled: showUserSelector,
    staleTime: 5 * 60 * 1000,
    meta: { errorTitle: 'Kişiler alınamadı' },
  })

  const contacts = (contactsResponse?.data || []).filter((c) => c.id !== user?.id)

  // Fetch messages for selected conversation - optimized
  const { data: messagesResponse } = useQuery({
    queryKey: ['messages', selectedConversation],
    queryFn: async () => {
      try {
        return await apiClient.get<{ success: boolean; data: { messages: Message[]; pagination: any } }>(
          `/api/messages?withUserId=${selectedConversation}&limit=100`
        )
      } catch (err: any) {
        if (err?.code === 'ECONNREFUSED' || !err?.response) {
          throw new Error('Sunucuya bağlanılamıyor')
        }
        throw err
      }
    },
    enabled: !!selectedConversation && isOnline,
    refetchOnWindowFocus: false,
    staleTime: 10000, // Consider data fresh for 10 seconds (messages update frequently via WebSocket)
    retry: (failureCount, error: any) => {
      if (error?.message?.includes('Sunucuya bağlanılamıyor') || !error?.response) {
        return false
      }
      return failureCount < 1
    },
    meta: { errorTitle: 'Mesajlar alınamadı' },
  })

  const messages = messagesResponse?.data?.messages

  // Mark received unread messages of the open thread as read
  useEffect(() => {
    if (!messages || !user?.id || !isOnline) return
    const unread = messages.filter((m) => m.receiverId === user.id && !m.isRead).slice(0, 50)
    if (unread.length === 0) return
    let cancelled = false
    Promise.allSettled(unread.map((m) => apiClient.patch(`/api/messages/${m.id}/read`))).then(() => {
      if (cancelled) return
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
    })
    return () => {
      cancelled = true
    }
  }, [messages, user?.id, isOnline, queryClient])

  // Send message mutation
  const sendMessageMutation = useMutation({
    mutationFn: (data: FormData) => apiClient.post('/api/messages', data, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages'] })
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      setNewMessage('')
      setAudioRecording(null)
      toast.success('Mesaj gönderildi')
    },
    onError: (error: any) => {
      toast.error('Mesaj gönderilemedi', getErrorMessage(error))
    }
  })

  // WebSocket integration. Payload: { type: 'new_message', message, timestamp } (C3)
  const selectedConversationRef = useRef(selectedConversation)
  selectedConversationRef.current = selectedConversation
  const toastRef = useRef(toast)
  toastRef.current = toast

  useEffect(() => {
    const handleNewMessage = (payload: any) => {
      const message: Message | undefined = payload?.message
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      if (!message) return

      // The conversation is identified by the other participant
      const otherUserId = message.senderId === user?.id ? message.receiverId : message.senderId
      queryClient.invalidateQueries({ queryKey: ['messages', otherUserId] })

      if (selectedConversationRef.current !== otherUserId && message.sender) {
        toastRef.current.info('Yeni mesaj', `${message.sender.firstName} ${message.sender.lastName}`)
      }
    }

    websocketService.subscribeToMessages()
    websocketService.onNewMessage(handleNewMessage)

    return () => {
      websocketService.offNewMessage(handleNewMessage)
      websocketService.unsubscribeFromMessages()
    }
  }, [queryClient, user?.id])

  // Release audio object URLs on unmount
  useEffect(() => {
    const audioElements = audioElementsRef.current
    const objectUrls = audioObjectUrlsRef.current
    return () => {
      audioElements.forEach((audio) => audio.pause())
      objectUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  // Auto-scroll to bottom
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages])

  useEffect(() => {
    if (selectedConversation) {
      setShowConversations(false)
    }
  }, [selectedConversation])

  // Audio recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      audioChunksRef.current = []
      recordingStartRef.current = Date.now()
      
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }

      mediaRecorder.onstop = () => {
        // Use the recorder's real container type (usually audio/webm;codecs=opus)
        const mimeType = mediaRecorder.mimeType || 'audio/webm'
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType })
        const audioUrl = URL.createObjectURL(audioBlob)
        // MediaRecorder webm blobs report duration=Infinity, so measure wall-clock time
        const duration = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000))
        setAudioRecording({
          blob: audioBlob,
          url: audioUrl,
          duration
        })
        stream.getTracks().forEach(track => track.stop())
      }

      mediaRecorderRef.current = mediaRecorder
      mediaRecorder.start()
      setIsRecording(true)
    } catch (error) {
      toast.error('Mikrofon erişimi reddedildi')
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
    }
  }

  // Audio endpoint requires the Bearer token, so fetch it as a blob (follows S3 redirects)
  const resolveAudioSource = async (audioUrl: string): Promise<string> => {
    if (audioUrl.startsWith('blob:')) return audioUrl
    const cached = audioObjectUrlsRef.current.get(audioUrl)
    if (cached) return cached
    const blob = await apiClient.get<Blob>(audioUrl, { responseType: 'blob' })
    const objectUrl = URL.createObjectURL(blob)
    audioObjectUrlsRef.current.set(audioUrl, objectUrl)
    return objectUrl
  }

  const playAudio = async (audioUrl: string | undefined, messageId: string) => {
    if (!audioUrl) {
      toast.error('Ses kaydı bulunamadı')
      return
    }

    audioElementsRef.current.forEach((audio, id) => {
      if (id !== messageId) {
        audio.pause()
        audio.currentTime = 0
      }
    })

    let audio = audioElementsRef.current.get(messageId)
    if (!audio) {
      try {
        audio = new Audio(await resolveAudioSource(audioUrl))
      } catch (error) {
        toast.error('Ses kaydı yüklenemedi', getErrorMessage(error))
        return
      }
      audioElementsRef.current.set(messageId, audio)
      audio.onended = () => setPlayingAudio(null)
    }

    if (playingAudio === messageId) {
      audio.pause()
      setPlayingAudio(null)
    } else {
      audio.play()
      setPlayingAudio(messageId)
    }
  }

  const sendMessage = async () => {
    if (!selectedConversation || (!newMessage.trim() && !audioRecording) || !isOnline) {
      return
    }

    const formData = new FormData()
    formData.append('receiverId', selectedConversation)
    formData.append('type', audioRecording ? 'VOICE' : 'TEXT')
    
    if (audioRecording) {
      formData.append('audioFile', audioRecording.blob, `voice-message.${extensionForMime(audioRecording.blob.type)}`)
      formData.append('duration', Math.round(audioRecording.duration).toString())
    } else {
      formData.append('content', newMessage)
    }

    sendMessageMutation.mutate(formData)
  }


  // Memoize filtered conversations
  const filteredConversations = useMemo(() => {
    if (!conversations) return []
    return conversations.filter(conv => {
      if (messageFilter === 'unread' && conv.unreadCount === 0) return false
      const priority = conv.lastMessage?.priority
      if (messageFilter === 'urgent' && priority !== 'HIGH' && priority !== 'URGENT') return false
      if (
        searchTerm &&
        !`${conv.otherUser?.firstName ?? ''} ${conv.otherUser?.lastName ?? ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase())
      ) return false
      return true
    })
  }, [conversations, messageFilter, searchTerm])

  if (isLoading) {
    return <PageLoading message="Mesajlar yükleniyor..." />
  }

  if (error) {
    return (
      <div className="coupon max-w-xl p-6">
        <Stamp tone="red" tilt size="lg">Bağlantı yok</Stamp>
        <h2 className="mt-4 font-cond text-xl font-extrabold uppercase">Mesajlar yüklenemedi</h2>
        <p className="mt-1 text-stock-600">Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.</p>
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries({ queryKey: ['conversations'] })}
          className="btn-secondary mt-5 h-11"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          Tekrar dene
        </button>
      </div>
    )
  }

  // Other participant of the open thread (from the list, or picked from contacts)
  const selectedPeer: Contact | null =
    conversations?.find((c) => c.conversationId === selectedConversation)?.otherUser ??
    (selectedContact?.id === selectedConversation ? selectedContact : null)

  const openConversation = (contact: Contact) => {
    setSelectedConversation(contact.id)
    setSelectedContact(contact)
    setShowConversations(false)
  }

  const closePicker = () => {
    setShowUserSelector(false)
    setUserSearchTerm('')
  }

  const threadOpen = !!selectedConversation
  const filters: { id: typeof messageFilter; label: string }[] = [
    { id: 'all', label: 'Tümü' },
    { id: 'unread', label: 'Okunmamış' },
    { id: 'urgent', label: 'Acil' },
  ]
  const visibleContacts = contacts.filter(
    (u) => !userSearchTerm || `${u.firstName} ${u.lastName}`.toLowerCase().includes(userSearchTerm.toLowerCase())
  )

  return (
    <div className="flex flex-col">
      <div className={clsx(threadOpen && !showConversations && 'max-lg:hidden')}>
        <PageHeader
          title="Mesajlar"
          meta="Birebir yazılı ve sesli mesajlar"
          actions={
            <button type="button" onClick={() => setShowUserSelector(true)} className="btn-secondary h-11 sm:h-10">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Yeni mesaj
            </button>
          }
        />
      </div>

      {!isOnline && (
        <div className="coupon mb-4 flex items-center gap-3 px-4 py-3" role="status">
          <WifiOff className="h-5 w-5 shrink-0 text-ochre-600" aria-hidden="true" />
          <p>
            <strong className="font-semibold">İnternet bağlantısı yok.</strong>{' '}
            <span className="text-stock-600">Bağlantı gelene kadar mesaj gönderilemez.</span>
          </p>
        </div>
      )}

      <div
        className={clsx(
          'coupon flex overflow-hidden lg:grid lg:h-[calc(100dvh-9.5rem)] lg:min-h-[32rem] lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]',
          threadOpen && 'max-lg:h-[calc(100dvh-10.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-lg:min-h-[22rem]'
        )}
      >
        {/* Conversation book */}
        <section
          aria-label="Konuşmalar"
          className={clsx(
            'min-h-0 w-full flex-col lg:flex lg:border-r lg:border-navy-900',
            showConversations ? 'flex' : 'hidden'
          )}
        >
          <header className="coupon-head">
            <h2>Konuşmalar</h2>
            <span className="text-sm text-stock-600">
              <span className="figure text-[15px]">{conversations?.length ?? 0}</span> kişi
            </span>
          </header>

          <div className="space-y-3 border-b border-navy-900 px-4 py-3">
            <div>
              <label htmlFor="conversation-search" className="sr-only">
                Konuşmalarda ara
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stock-500" aria-hidden="true" />
                <input
                  id="conversation-search"
                  type="search"
                  placeholder="Kişi ara"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="input h-11 pl-9 sm:h-10"
                />
              </div>
            </div>
            <div role="group" aria-label="Konuşma filtresi" className="flex">
              {filters.map((f, i) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={messageFilter === f.id}
                  onClick={() => setMessageFilter(f.id)}
                  className={clsx(
                    'h-11 flex-1 border border-navy-900 font-cond text-sm font-bold uppercase tracking-[0.06em] transition-colors sm:h-9',
                    i > 0 && '-ml-px',
                    messageFilter === f.id ? 'bg-navy-900 text-white' : 'bg-coupon text-navy-900 hover:bg-navy-50'
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {filteredConversations.length > 0 ? (
              <ul>
                {filteredConversations.map((conv) => {
                  const otherUser = conv.otherUser
                  const isSelected = selectedConversation === conv.conversationId
                  const name = otherUser ? `${otherUser.firstName} ${otherUser.lastName}` : 'Bilinmeyen'
                  return (
                    <li key={conv.conversationId} className="book-row">
                      <button
                        type="button"
                        onClick={() => openConversation(conv.otherUser)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={clsx(
                          'grid min-h-[64px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left transition-colors',
                          isSelected ? 'bg-navy-50' : 'hover:bg-stock-50'
                        )}
                      >
                        <span className="min-w-0 truncate">
                          <span className={clsx('font-semibold', isSelected && 'underline decoration-navy-900 underline-offset-4')}>
                            {name}
                          </span>
                          {otherUser?.role && <span className="ml-2 text-sm text-stock-600">{roleLabel(otherUser.role)}</span>}
                        </span>
                        {conv.lastMessage ? (
                          <span className="figure text-[13px]">
                            {formatMessageTime(conv.lastMessage.timestamp || conv.lastMessage.createdAt)}
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="min-w-0 truncate text-sm text-stock-700">
                          {conv.lastMessage?.type === 'VOICE' ? 'Sesli mesaj' : conv.lastMessage?.content || 'Mesaj yok'}
                        </span>
                        {conv.unreadCount > 0 ? (
                          <Stamp tone="carbon" className="justify-self-end">
                            <span className="sr-only">Okunmamış: </span>
                            {conv.unreadCount}
                          </Stamp>
                        ) : (
                          <span />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="px-4 py-6">
                <p className="text-[15px] text-stock-600">
                  {conversations && conversations.length > 0 ? 'Bu filtreye uyan konuşma yok.' : 'Henüz konuşma yok'}
                </p>
                <button type="button" onClick={() => setShowUserSelector(true)} className="btn-secondary mt-4 h-11 sm:h-10">
                  Yeni mesaj başlat
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Thread */}
        <section
          aria-label={selectedPeer ? `${selectedPeer.firstName} ${selectedPeer.lastName} ile konuşma` : 'Konuşma'}
          className={clsx('min-h-0 w-full flex-col bg-stock-50 lg:flex', showConversations ? 'hidden' : 'flex')}
        >
          {selectedConversation ? (
            <>
              <header className="flex items-center gap-2 border-b border-navy-900 bg-coupon px-2 py-1.5 lg:px-4 lg:py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowConversations(true)
                    setSelectedConversation(null)
                    setSelectedContact(null)
                  }}
                  className="btn-ghost h-11 w-11 shrink-0 px-0 lg:hidden"
                  aria-label="Konuşmalara dön"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                {selectedPeer && (
                  <div className="min-w-0">
                    <h2 className="label-caps truncate text-base">
                      {selectedPeer.firstName} {selectedPeer.lastName}
                    </h2>
                    {selectedPeer.role && <p className="truncate text-sm text-stock-600">{roleLabel(selectedPeer.role)}</p>}
                  </div>
                )}
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
                {messages && messages.length > 0 ? (
                  <ol className="space-y-3" aria-label="Mesajlar">
                    {[...messages].reverse().map((message) => (
                      <MessageSlip
                        key={message.id}
                        message={message}
                        isOwn={message.senderId === user?.id}
                        isPlaying={playingAudio === message.id}
                        onPlay={playAudio}
                      />
                    ))}
                  </ol>
                ) : (
                  <EmptyLine>Henüz mesaj yok. İlk mesajı aşağıdan yazın.</EmptyLine>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <div className="border-t border-navy-900 bg-coupon p-3 sm:p-4">
                {isRecording && (
                  <p className="mb-2.5 flex items-center gap-2 text-sm text-stock-700" role="status">
                    <Stamp tone="red">Kayıt</Stamp>
                    Ses kaydediliyor. Bitirmek için durdurun.
                  </p>
                )}
                {audioRecording && (
                  <div className="mb-3 flex items-center gap-3 border border-dashed border-navy-900 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => playAudio(audioRecording.url, 'preview')}
                      className="btn-secondary h-11 w-11 shrink-0 px-0"
                      aria-label={playingAudio === 'preview' ? 'Kaydı duraklat' : 'Kaydı dinle'}
                    >
                      {playingAudio === 'preview' ? <Pause className="h-5 w-5" aria-hidden="true" /> : <Play className="h-5 w-5" aria-hidden="true" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="label-caps text-2xs text-stock-600">Gönderilecek ses kaydı</p>
                      <p className="figure text-xl leading-tight">{formatDuration(audioRecording.duration)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(audioRecording.url)
                        setAudioRecording(null)
                      }}
                      className="btn-ghost h-11 w-11 shrink-0 px-0 hover:text-stamp-600"
                      aria-label="Ses kaydını sil"
                    >
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <label htmlFor="message-input" className="sr-only">
                    Mesaj
                  </label>
                  <textarea
                    id="message-input"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Mesaj yazın..."
                    disabled={!!audioRecording || !isOnline}
                    className="input h-auto max-h-32 min-h-[44px] flex-1 resize-none py-2.5"
                    rows={1}
                    onKeyPress={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        sendMessage()
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={isRecording ? stopRecording : startRecording}
                    disabled={!!audioRecording || !isOnline}
                    className={clsx('h-11 w-11 shrink-0 px-0', isRecording ? 'btn-danger' : 'btn-secondary')}
                    aria-label={isRecording ? 'Kaydı durdur' : 'Sesli mesaj kaydet'}
                    aria-pressed={isRecording}
                  >
                    {isRecording ? <Square className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={sendMessageMutation.isPending || (!newMessage.trim() && !audioRecording) || !isOnline}
                    aria-busy={sendMessageMutation.isPending}
                    className="btn-primary h-11 shrink-0 max-sm:w-11 max-sm:px-0"
                    aria-label="Gönder"
                  >
                    {sendMessageMutation.isPending ? (
                      <LoadingSpinner size="sm" />
                    ) : (
                      <Send className="h-5 w-5" aria-hidden="true" />
                    )}
                    <span className="max-sm:hidden">Gönder</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-start justify-center px-8">
              <h2 className="label-caps text-base">Bir konuşma seçin</h2>
              <p className="mt-1 text-[15px] text-stock-600">
                Soldaki listeden bir kişi seçin ya da yeni bir mesaj başlatın.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Contact picker */}
      <CouponDialog open={showUserSelector} onClose={closePicker} title="Yeni mesaj" closeOnBackdrop>
        <div className="border-b border-navy-900 px-4 py-3">
          <label htmlFor="contact-search" className="field-label">
            Kişi ara
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stock-500" aria-hidden="true" />
            <input
              id="contact-search"
              type="search"
              placeholder="Ad veya soyad"
              value={userSearchTerm}
              onChange={(e) => setUserSearchTerm(e.target.value)}
              className="input h-11 pl-9"
              autoFocus
            />
          </div>
        </div>
        {isLoadingContacts ? (
          <div className="flex justify-center py-12">
            <LoadingSpinner />
          </div>
        ) : visibleContacts.length > 0 ? (
          <ul>
            {visibleContacts.map((u) => {
              const existingConv = conversations?.find((c) => c.conversationId === u.id)
              return (
                <li key={u.id} className="book-row">
                  <button
                    type="button"
                    onClick={() => {
                      openConversation(u)
                      closePicker()
                    }}
                    className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-navy-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {u.firstName} {u.lastName}
                      </span>
                      {u.role && <span className="block truncate text-sm text-stock-600">{roleLabel(u.role)}</span>}
                    </span>
                    {existingConv && (
                      <span className="font-cond text-xs font-bold uppercase tracking-[0.06em] text-navy-700">Devam et</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <EmptyLine>Kullanıcı bulunamadı</EmptyLine>
        )}
      </CouponDialog>
    </div>
  )
}

export default function MessagesPage() {
  return (
    <ErrorBoundary>
      <RoleGuard requiredRole={ROUTE_ROLES.messages}>
        <MessagesPageContent />
      </RoleGuard>
    </ErrorBoundary>
  )
}
