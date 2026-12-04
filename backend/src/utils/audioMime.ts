/**
 * Audio MIME type helpers shared by local and S3 storage.
 *
 * Browsers report MediaRecorder output with parameters
 * (e.g. "audio/webm;codecs=opus") and may upload blobs without a file
 * extension, so the extension is derived from the MIME type when needed.
 */

// Canonical base MIME type -> file extension
export const AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

// Common aliases -> canonical base MIME type
const MIME_ALIASES: Record<string, string> = {
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/mp3': 'audio/mpeg',
  'audio/x-mp3': 'audio/mpeg',
  'audio/mpeg3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/aac': 'audio/mp4',
  'audio/x-aac': 'audio/mp4',
  'audio/opus': 'audio/ogg',
};

export const ALLOWED_AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'oga', 'opus', 'webm', 'm4a', 'mp4', 'aac'];

/**
 * Strip parameters, lowercase and map aliases: "audio/webm;codecs=opus" -> "audio/webm".
 * Returns null when the type is not an allowed audio type.
 */
export function normalizeAudioMimeType(mimetype: string | undefined | null): string | null {
  if (!mimetype || typeof mimetype !== 'string') {
    return null;
  }
  const base = mimetype.split(';')[0].trim().toLowerCase();
  const canonical = MIME_ALIASES[base] || base;
  return AUDIO_MIME_TO_EXT[canonical] ? canonical : null;
}

/**
 * Resolve the storage extension for an upload: keep an allowed extension from the
 * original name, otherwise derive it from the MIME type.
 * Throws when the MIME type is not a supported audio type.
 */
export function resolveAudioFileType(
  filename: string | undefined | null,
  mimetype: string | undefined | null
): { mimeType: string; ext: string } {
  const mimeType = normalizeAudioMimeType(mimetype);
  if (!mimeType) {
    throw new Error(`Unsupported file type: ${mimetype}`);
  }

  const match = /\.([a-zA-Z0-9]{1,5})$/.exec(filename || '');
  const nameExt = match ? match[1].toLowerCase() : '';
  const ext = nameExt && ALLOWED_AUDIO_EXTENSIONS.includes(nameExt) ? nameExt : AUDIO_MIME_TO_EXT[mimeType];

  return { mimeType, ext };
}

/**
 * Filename without its extension, reduced to safe characters.
 */
export function safeAudioBaseName(filename: string | undefined | null, maxLength = 60): string {
  const base = (filename || 'audio').replace(/\.[a-zA-Z0-9]{1,5}$/, '');
  const safe = base.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').substring(0, maxLength);
  return safe || 'audio';
}
