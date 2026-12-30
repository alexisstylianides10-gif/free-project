import type { Hint } from "@cards/kit";
import { useEffect, useRef, useState } from "preact/hooks";
import { play } from "../sound.ts";
import type { Strings } from "../strings.ts";
import type { Screen, Seat } from "../table.ts";
import { useNotice, useSending } from "../table-hooks.ts";
import type { AnyAction, Pair, View } from "./spec.ts";

export type ShelfHint = Hint<AnyAction>;
export interface Props {
  screen: Screen<View> & { view: View };
  seat: Seat<View, AnyAction, ShelfHint>;
}

/** Sending moves and asking for hints. */
export function useMoves({ screen: { view }, seat }: Props, t: Strings) {
  const [notice, setNotice] = useNotice();
  const [busy, setBusy] = useSending(view.version);
  const [hint, setHint] = useState<{ version: number; hint: ShelfHint } | null>(null);
  const [asking, setAsking] = useState(false);
  const perform = async (action: AnyAction): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    const error = await seat.send(view.version, action);
    setBusy(false);
    if (error && error !== "outOfDate") setNotice(t.moveFailed);
    return !error;
  };
  const help = async () => {
    setAsking(true);
    try {
      const found = await seat.hint(view.version);
      if (found) setHint({ version: view.version, hint: found });
    } catch {
      setNotice(t.noHint);
    }
    setAsking(false);
  };
  return { notice, setNotice, busy, perform, help, asking, advice: hint?.version === view.version ? hint.hint : null };
}

/** Tells the player that it is their turn. */
export function useTurnSound(mine: boolean) {
  useEffect(() => {
    if (!mine) return;
    const timer = setTimeout(() => play("turn"), 250);
    return () => clearTimeout(timer);
  }, [mine]);
}

type News = { id: string; title: Pair; note?: Pair; seat: number } | null;
/** News that came in while watching. Nothing old is shown after a refresh. */
export function useNews(news: News): News {
  const first = useRef(news?.id);
  return news && news.id !== first.current ? news : null;
}
