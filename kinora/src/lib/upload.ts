import { DOCUMENT_MAX, IMAGE_TYPES, VIDEO_MAX, VIDEO_TYPES } from '@shared/constants'
import { ApiError, sendFile } from './api'

type Kind = 'avatar' | 'family' | 'post' | 'memory' | 'document'

function draw(source: CanvasImageSource, width: number, height: number, max: number, square = false) {
  const scale = Math.min(1, max / (square ? Math.min(width, height) : Math.max(width, height)))
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  const side = Math.min(w, h)
  const canvas = document.createElement('canvas')
  canvas.width = square ? side : w
  canvas.height = square ? side : h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, square ? (side - w) / 2 : 0, square ? (side - h) / 2 : 0, w, h)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/jpeg', 0.86))
}

async function videoFrame(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = url
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve
      video.onerror = reject
      setTimeout(reject, 8000)
    })
    video.currentTime = Math.min(1, video.duration / 2 || 0)
    await new Promise((resolve, reject) => {
      video.onseeked = resolve
      setTimeout(reject, 4000)
    })
    return await draw(video, video.videoWidth, video.videoHeight, 640)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Uploads one file and returns its id. Photos are redrawn first, which shrinks them and removes the location stored inside. */
export async function upload(kind: Kind, file: File): Promise<string> {
  const query = `/media?kind=${kind}&name=${encodeURIComponent(file.name)}`
  if (kind === 'document') {
    if (file.size > DOCUMENT_MAX) throw new ApiError(413, 'Documents can be up to 15 MB.')
    return (await sendFile('POST', query, file)).id
  }
  let main: Blob = file
  let thumb: Blob | null = null
  if (VIDEO_TYPES.includes(file.type)) {
    if (file.size > VIDEO_MAX) throw new ApiError(413, `${file.name} is too large. Videos can be up to 90 MB.`)
    thumb = await videoFrame(file).catch(() => null)
  } else {
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      throw new ApiError(415, `${file.name} could not be opened. Try a JPEG or PNG.`)
    }
    const square = kind === 'avatar' || kind === 'family'
    // Redrawing a GIF would stop it moving.
    if (file.type !== 'image/gif' || square) main = await draw(bitmap, bitmap.width, bitmap.height, square ? 512 : 2400, square)
    else if (!IMAGE_TYPES.includes(file.type)) throw new ApiError(415, 'This file type is not supported.')
    if (!square) thumb = await draw(bitmap, bitmap.width, bitmap.height, 640)
    bitmap.close()
  }
  const { id } = await sendFile('POST', query, main)
  if (thumb) await sendFile('PUT', `/media/${id}/thumb`, thumb).catch(() => undefined)
  return id
}
