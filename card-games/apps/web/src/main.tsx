import { render } from "preact";
import { App } from "./App.tsx";
import { serverTables } from "./server-tables.ts";
import "./style.css";

render(<App tables={serverTables()} />, document.getElementById("app")!);
