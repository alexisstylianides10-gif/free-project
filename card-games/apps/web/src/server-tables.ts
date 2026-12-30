import type { Link, Screen, Seat, Tables } from "./table.ts";

const SAVED = "cards.seat";

interface Saved {
  table: string;
  token: string;
}

// Storage can be switched off in the browser. The game still works without it.
const save = (saved: Saved | null) => {
  try {
    if (saved) localStorage.setItem(SAVED, JSON.stringify(saved));
    else localStorage.removeItem(SAVED);
  } catch {}
};
const load = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(SAVED) ?? "null");
  } catch {
    return null;
  }
};

async function call(method: string, path: string, body?: unknown, token?: string) {
  const response = await fetch(`/api/tables${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

function seatAt<V extends { version: number }, A, H, R>({ table, token }: Saved): Seat<V, A, H, R> {
  let show: ((screen: Screen<V>) => void) | null = null;
  let newest = -1;

  // Replies and pushes can arrive in either order. Never go back in time.
  const receive = (screen: Screen<V>) => {
    const version = screen.view?.version ?? -1;
    if (version < newest) return;
    newest = version;
    show?.(screen);
  };

  return {
    watch(onScreen, onLink) {
      show = onScreen;
      let socket: WebSocket | null = null;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let failures = 0;
      let stopped = false;
      let answered = true;

      const stop = (link?: Link) => {
        stopped = true;
        clearTimeout(retry);
        clearInterval(heartbeat);
        socket?.close();
        document.removeEventListener("visibilitychange", wake);
        removeEventListener("online", wake);
        if (link) onLink(link);
      };

      const connect = () => {
        if (stopped) return;
        clearTimeout(retry);
        const url = new URL(`/api/tables/${table}/live`, location.href);
        url.protocol = url.protocol.replace("http", "ws");
        const current = new WebSocket(url, ["cards.live", token]);
        socket = current;
        current.onopen = () => {
          failures = 0;
          answered = true;
          onLink("live");
        };
        current.onmessage = (e) => {
          if (e.data === "pong") answered = true;
          else receive(JSON.parse(e.data));
        };
        current.onclose = (e) => {
          if (stopped || current !== socket) return;
          if (e.code === 4000) return stop("elsewhere");
          if (e.code === 4001) return stop("gone");
          onLink("lost");
          // The browser does not say why a connection was refused, so ask.
          void call("GET", `/${table}`, undefined, token)
            .then(({ status, body }) => {
              if (status === 200) receive(body);
              else if (status === 401 || status === 404) stop("gone");
            })
            .catch(() => {});
          retry = setTimeout(connect, Math.min(10_000, 500 * 2 ** failures++));
        };
      };

      // Phones cut connections when the screen locks, often without saying so.
      const wake = () => {
        if (document.visibilityState === "visible" && !stopped && socket?.readyState !== WebSocket.CONNECTING) connect();
      };
      heartbeat = setInterval(() => {
        if (socket?.readyState !== WebSocket.OPEN) return;
        if (!answered) return connect();
        answered = false;
        socket.send("ping");
      }, 15_000);
      document.addEventListener("visibilitychange", wake);
      addEventListener("online", wake);
      connect();
      return () => {
        show = null;
        stop();
      };
    },

    async send(version, action) {
      try {
        const { status, body } = await call("POST", `/${table}/actions`, { version, action }, token);
        if (body.view) receive(body);
        return status === 200 ? null : (body.code ?? "failed");
      } catch {
        return "offline";
      }
    },

    async hint(version) {
      const { status, body } = await call("GET", `/${table}/hint`, undefined, token);
      if (status !== 200) throw new Error(body.code);
      return body.version === version ? body.hint : null;
    },

    async review(hand) {
      const { status, body } = await call("GET", `/${table}/review/${hand}`, undefined, token);
      if (status !== 200) throw new Error(body.code);
      return body.review;
    },

    leave: () => save(null),
  };
}

/** Tables kept by the server, which is the only one who knows all the cards. */
export function serverTables<V extends { version: number }, A, H, R>(): Tables<V, A, H, R> {
  return {
    async open(table) {
      const opened = await call("POST", "", table);
      if (opened.status !== 201) throw new Error(opened.body.code);
      const joined = await call("POST", `/${opened.body.table}/join`);
      if (joined.status !== 200) throw new Error(joined.body.code);
      const saved = { table: opened.body.table, token: joined.body.token };
      save(saved);
      return seatAt(saved);
    },
    resume() {
      const saved = load();
      return saved && seatAt(saved);
    },
  };
}
