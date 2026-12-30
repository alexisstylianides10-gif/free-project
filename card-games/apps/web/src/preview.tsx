import { biriba } from "@cards/biriba";
import { king } from "@cards/king";
import { pilotta } from "@cards/pilotta";
import { agonia } from "@cards/agonia";
import { xeri } from "@cards/xeri";
import { render } from "preact";
import { App } from "./App.tsx";
import { localTables } from "./local-tables.ts";
import "./style.css";

render(<App tables={localTables(new Map<string, never>([[pilotta.id, pilotta as never], [biriba.id, biriba as never], [king.id, king as never], [xeri.id, xeri as never], [agonia.id, agonia as never]]))} />, document.getElementById("app")!);
