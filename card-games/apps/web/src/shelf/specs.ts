import { bourloto } from "./bourloto.tsx";
import { diloti } from "./diloti.tsx";
import { eksintaeksi } from "./eksintaeksi.tsx";
import { kontsina } from "./kontsina.tsx";
import { koumkan } from "./koumkan.tsx";
import { koupes } from "./koupes.tsx";
import { prefa } from "./prefa.tsx";
import type { Spec } from "./spec.ts";
import { thanasis } from "./thanasis.tsx";
import { vida } from "./vida.tsx";

export const specs = [diloti, kontsina, koumkan, thanasis, prefa, koupes, bourloto, vida, eksintaeksi] as unknown as readonly Spec[];
