export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message)
  }
  get offline() {
    return this.status === 0
  }
}

async function read(res: Response) {
  const data = (await res.json().catch(() => null)) as any
  if (!res.ok) throw new ApiError(res.status, data?.error ?? data?.message ?? 'Something went wrong. Please try again.', data?.code)
  return data
}

async function send(path: string, init: RequestInit) {
  try {
    return await fetch(`/api${path}`, { credentials: 'same-origin', ...init })
  } catch {
    throw new ApiError(0, navigator.onLine ? 'Kinora could not be reached. Nothing was saved.' : 'You are offline. Nothing was saved.')
  }
}

export async function api<T = { ok: true }>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  return read(await send(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
}

export async function sendFile(method: 'POST' | 'PUT', path: string, file: Blob): Promise<{ id: string }> {
  return read(await send(path, { method, headers: { 'content-type': file.type }, body: file }))
}

export const mediaUrl = (id: string, thumb = false) => `/api/media/${id}${thumb ? '?size=thumb' : ''}`
