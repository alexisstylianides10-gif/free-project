import { type AnySeat, type Link, Refused, type Screen, type Tables } from "./table.ts";

const SAVED = "cards.seats";
const INVITED = /^\/t\/([A-Z2-7]{12})$/;

interface Saved {
  table: string;
  token: string;
  friends: boolean;
}

// Storage can be switched off in the browser. The game still works without it.
const load = (): Saved[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SAVED) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
/** Newest first. A few are kept, so that opening a friend's link does not lose the game before it. */
const save = (list: Saved[]) => {
  try {
    localStorage.setItem(SAVED, JSON.stringify(list.slice(0, 8)));
  } catch {}
};
const remember = (saved: Saved) => save([saved, ...load().filter((s) => s.table !== saved.table)]);
const forget = (table: string) => save(load().filter((s) => s.table !== table));

/** Going through a whole hand takes the server longer than a move does. */
const verbTime = (path: string) => (path.includes("/review/") ? 60_000 : 12_000);

async function call(method: string, path: string, body?: unknown, token?: string) {
  const response = await fetch(`/api/tables${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    // Leaving still reaches the server if the page is closed right after.
    // On a bad connection a reply can get lost. Better to say so than to wait for ever.
    signal: AbortSignal.timeout(verbTime(path)),
    keepalive: path.endsWith("/leave"),
  });
  return { status: response.status, body: await response.json() };
}

function seatAt({ table, token, friends }: Saved): AnySeat {
  let show: ((screen: Screen<unknown>) => void) | null = null;
  let newest = -1;

  // Replies and pushes can arrive in either order. Never go back in time.
  const receive = (screen: Screen<unknown>) => {
    if (screen.revision < newest) return;
    newest = screen.revision;
    show?.(screen);
  };

  const ask = async (verb: string, body?: unknown) => {
    try {
      const answer = await call("POST", `/${table}/${verb}`, body, token);
      if (answer.body.players) receive(answer.body);
      return answer.status === 200 ? null : ((answer.body.code as string) ?? "failed");
    } catch {
      return "offline";
    }
  };

  return {
    id: table,
    invite: friends ? `${location.origin}/t/${table}` : null,

    watch(onScreen, onLink, onReaction) {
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
          if (e.data === "pong") {
            answered = true;
            return;
          }
          const message = JSON.parse(e.data);
          if (message.reaction) onReaction(message.seat, message.reaction);
          else receive(message);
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

    send: (version, action) => ask("actions", { version, action }),
    sit: (seat) => ask("sit", { seat }),
    start: () => ask("start"),
    remove: (seat) => ask("remove", { seat }),
    back: () => ask("back"),
    react: (reaction) => void ask("react", { reaction }),

    async hint(version) {
      const { status, body } = await call("GET", `/${table}/hint`, undefined, token);
      if (status !== 200) throw new Error(body.code);
      return body.version === version ? body.hint : null;
    },

    async review(round, hand) {
      const { status, body } = await call("GET", `/${table}/review/${round}/${hand}`, undefined, token);
      if (status !== 200) throw new Error(body.code);
      return body.review;
    },

    leave() {
      forget(table);
      void ask("leave");
    },
  };
}

/** Tables kept by the server, which is the only one who knows all the cards. */
export function serverTables(): Tables {
  const sit = async (table: string, name?: string) => {
    const joined = await call("POST", `/${table}/join`, { name });
    if (joined.status !== 200) throw new Refused(joined.body.code, joined.body.minutes);
    const saved = { table, token: joined.body.token, friends: name !== undefined };
    remember(saved);
    return seatAt(saved);
  };
  return {
    pretend: false,
    async open(table, name) {
      const opened = await call("POST", "", { ...table, friends: name !== undefined });
      if (opened.status !== 201) throw new Refused(opened.body.code);
      return sit(opened.body.table, name);
    },
    invited: () => INVITED.exec(location.pathname)?.[1] ?? null,
    async look(table) {
      const { status, body } = await call("GET", `/${table}/invite`);
      if (status !== 200) throw new Refused(body.code);
      return body;
    },
    join: sit,
    resume(table) {
      const saved = load().find((s) => table === undefined || s.table === table);
      return saved ? seatAt(saved) : null;
    },
    address(seat) {
      const path = seat?.invite ? new URL(seat.invite).pathname : "/";
      if (location.pathname !== path) history.replaceState(null, "", path);
    },
  };
}
