import { pilotta } from "@cards/pilotta";
import { render } from "preact";
import { App } from "./App.tsx";
import { localTables } from "./local-tables.ts";
import "./style.css";

render(<App tables={localTables(new Map([[pilotta.id, pilotta as never]]))} />, document.getElementById("app")!);
