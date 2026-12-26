import { DurableObject, exports } from 'cloudflare:workers'
import type { Topic } from '@shared/types'
import type { Ctx } from './context'
import { log } from './context'

/**
 * One hub per family. It holds the open sockets and says which topics changed.
 * It never carries content: the app refetches through the API, where permissions are checked.
 */
export class FamilyHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  /** Only reachable from the Worker, which sets the member header after authentication. */
  override async fetch(request: Request) {
    const memberId = request.headers.get('x-kinora-member')
    if (!memberId) return new Response(null, { status: 400 })
    const pair = new WebSocketPair()
    const open = this.ctx.getWebSockets(memberId)
    // Keeps one person from holding an unlimited number of sockets.
    for (const ws of open.slice(0, Math.max(0, open.length - 9))) ws.close(1008, 'Too many connections')
    this.ctx.acceptWebSocket(pair[1], [memberId])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  publish(topics: Topic[], to?: string[]) {
    const data = JSON.stringify({ topics })
    const sockets = to ? to.flatMap((id) => this.ctx.getWebSockets(id)) : this.ctx.getWebSockets()
    for (const ws of sockets) {
      try {
        ws.send(data)
      } catch {
        // The socket is closing. The app refetches when it reconnects.
      }
    }
  }

  disconnect(memberId: string) {
    for (const ws of this.ctx.getWebSockets(memberId)) ws.close(4001, 'Membership ended')
  }

  override webSocketMessage() {}
  override webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code)
    } catch {
      // Already closed.
    }
  }
}

export const hub = (familyId: string) => exports.FamilyHub.getByName(familyId)

export async function publish(familyId: string, topics: Topic[], to?: string[]) {
  try {
    await hub(familyId).publish(topics, to)
  } catch (e) {
    log('error', 'live update failed', { error: String(e) })
  }
}

/** Tells open apps to refresh. The change is already saved, so this never blocks or fails the request. */
export function changed(c: Ctx, topics: Topic[], to?: string[]) {
  c.executionCtx.waitUntil(publish(c.var.family.id, topics, to))
}
