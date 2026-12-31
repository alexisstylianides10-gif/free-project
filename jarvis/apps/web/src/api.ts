export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const data = await res.json().catch(() => null) as { error?: string } | null;
  throw new ApiError(data?.error ?? `The server did not respond properly (${res.status})`, res.status);
}

export async function api<T>(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", json?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: json ? { "Content-Type": "application/json" } : undefined, body: json ? JSON.stringify(json) : undefined });
  } catch { throw new ApiError("I can't reach the server. Check your connection.", 0); }
  return (await check(res)).json() as Promise<T>;
}
export const speak = async (text: string, signal: AbortSignal, voice?: string) =>
  check(await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice }), signal }));
export const transcribe = async (wav: Blob) =>
  ((await check(await fetch("/api/voice/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav }))).json() as Promise<{ text: string }>);
