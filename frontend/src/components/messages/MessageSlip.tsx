import { Check, CheckCheck, Pause, Play } from 'lucide-react'
import clsx from 'clsx'
import type { Message } from '@/types'
import { formatDuration, formatMessageTime } from './messageFormat'

interface MessageSlipProps {
  message: Message
  isOwn: boolean
  isPlaying: boolean
  onPlay: (audioUrl: string | undefined, messageId: string) => void
}

/**
 * A message as a paper slip: own messages are navy-outlined slips on the
 * right, the other person's are white slips on the left. The foot of the slip
 * carries the time in carbon figures.
 */
export function MessageSlip({ message, isOwn, isPlaying, onPlay }: MessageSlipProps) {
  const isVoice = message.type === 'VOICE'
  const read = !!message.readBy && message.readBy.length > 0
  const sentAt = message.timestamp || message.createdAt

  return (
    <li className={clsx('flex', isOwn ? 'justify-end' : 'justify-start')}>
      <div
        className={clsx(
          'w-fit max-w-[88%] bg-coupon sm:max-w-md',
          isOwn ? 'border border-navy-900' : 'border border-stock-300 shadow-sm'
        )}
      >
        {!isOwn && (
          <p className="px-3 pt-2 label-caps text-2xs text-navy-700">
            {message.sender?.firstName} {message.sender?.lastName}
          </p>
        )}

        {isVoice ? (
          <div className="flex min-w-[13rem] items-center gap-3 px-3 py-2.5">
            <button
              type="button"
              onClick={() => onPlay(message.audioUrl, message.id)}
              className="btn-secondary h-11 w-11 shrink-0 px-0"
              aria-label={isPlaying ? 'Sesli mesajı duraklat' : 'Sesli mesajı oynat'}
              aria-pressed={isPlaying}
            >
              {isPlaying ? <Pause className="h-5 w-5" aria-hidden="true" /> : <Play className="h-5 w-5" aria-hidden="true" />}
            </button>
            <div className="min-w-0">
              <p className="label-caps text-2xs text-stock-600">Sesli mesaj</p>
              <p className="figure text-xl leading-tight">{formatDuration(message.duration || 0)}</p>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words px-3 py-2 text-[15px] leading-relaxed">{message.content}</p>
        )}

        <div
          className={clsx(
            'flex items-center gap-1.5 border-t border-dashed px-3 py-1',
            isOwn ? 'justify-end border-navy-300' : 'border-stock-300'
          )}
        >
          <time dateTime={new Date(sentAt).toISOString()} className="figure text-[13px]">
            {formatMessageTime(sentAt)}
          </time>
          {isOwn &&
            (read ? (
              <CheckCheck className="h-3.5 w-3.5 text-carbon-700" aria-label="Okundu" />
            ) : (
              <Check className="h-3.5 w-3.5 text-stock-600" aria-label="Gönderildi" />
            ))}
        </div>
      </div>
    </li>
  )
}
