import { agonia } from "@cards/agonia";
import { biriba } from "@cards/biriba";
import { bourloto } from "@cards/bourloto";
import { diloti } from "@cards/diloti";
import { eksintaeksi } from "@cards/eksintaeksi";
import { king } from "@cards/king";
import { kontsina } from "@cards/kontsina";
import { koumkan } from "@cards/koumkan";
import { koupes } from "@cards/koupes";
import { pilotta } from "@cards/pilotta";
import { prefa } from "@cards/prefa";
import { thanasis } from "@cards/thanasis";
import { vida } from "@cards/vida";
import { xeri } from "@cards/xeri";
import { render } from "preact";
import { App } from "./App.tsx";
import { pretendAccounts } from "./pretend-accounts.ts";
import { localTables } from "./local-tables.ts";
import "./style.css";

const games = new Map<string, never>([pilotta, biriba, king, xeri, agonia, diloti, kontsina, koumkan, thanasis, prefa, koupes, bourloto, vida, eksintaeksi].map((g) => [g.id, g as never]));

render(<App tables={localTables(games)} accounts={pretendAccounts()} arrival={{ result: null, friend: null }} />, document.getElementById("app")!);
