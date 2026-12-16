import { imagePrompt } from '../shared/defaults.ts'
import type { Draft, Photo, Protocol } from '../shared/types.ts'

export function photoType(bytes: Uint8Array) {
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) return 'image/png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
  )
    return 'image/webp'
}

export function photoLimit(images: readonly { size: number }[], protocol: Protocol) {
  const mib = 1024 * 1024
  if (images.length > 8) return 'count'
  if (protocol === 'messages' && images.some((f) => f.size > 5 * mib)) return 'messages'
  if (images.some((f) => f.size > 10 * mib)) return 'single'
  if (images.reduce((sum, f) => sum + f.size, 0) > 20 * mib) return 'total'
}

export function photoPatch(d: Draft, images: Photo[], en: boolean, protect: boolean): Partial<Draft> {
  if (protect || d.userMode === 'json' || d.raw !== undefined) return { images }
  const user = imagePrompt(d.user, d.images.length, images.length, en)
  return user === d.user ? { images } : { images, user }
}

export async function readPhoto(file: File, signal: AbortSignal): Promise<Photo> {
  const mime = photoType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (!mime) throw new Error('Unknown image type')
  signal.throwIfAborted()
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener('abort', abort, { once: true })
    reader.onloadend = () => {
      signal.removeEventListener('abort', abort)
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(reader.error)
    }
    reader.readAsDataURL(file.slice(0, file.size, mime))
  })
  const preview = new Image()
  preview.src = data
  await preview.decode()
  return { name: file.name, data, size: file.size, width: preview.naturalWidth, height: preview.naturalHeight }
}
