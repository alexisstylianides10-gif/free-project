const RETURN = "cards.return";

/** What brought someone here, if not just the address: back from Google, or a friend's personal link. */
export interface Arrival {
  result: string | null;
  friend: string | null;
}

/** Keeps the place for someone who goes to Google to sign in. */
export function comeBackTo(path: string) {
  try {
    sessionStorage.setItem(RETURN, path);
  } catch {}
}

const friendIn = (params: URLSearchParams) => /^[A-Za-z0-9_]{3,16}$/.exec(params.get("friend") ?? "")?.[0] ?? null;

/** Reads the address once and tidies it, before anything else looks at it. */
export function arrive(): Arrival {
  const params = new URLSearchParams(location.search);
  const result = params.get("account");
  if (!result) {
    const friend = friendIn(params);
    if (location.search) history.replaceState(null, "", location.pathname);
    return { result: null, friend };
  }
  let back = "/";
  try {
    back = sessionStorage.getItem(RETURN) ?? "/";
    sessionStorage.removeItem(RETURN);
  } catch {}
  const url = new URL(back, location.origin);
  history.replaceState(null, "", url.origin === location.origin ? url.pathname : "/");
  return { result, friend: friendIn(url.searchParams) };
}
