import { biriba } from "@cards/biriba";
import { pilotta } from "@cards/pilotta";
import { render } from "preact";
import { App } from "./App.tsx";
import { localTables } from "./local-tables.ts";
import "./style.css";

render(<App tables={localTables(new Map<string, never>([[pilotta.id, pilotta as never], [biriba.id, biriba as never]]))} />, document.getElementById("app")!);
