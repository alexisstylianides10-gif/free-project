import { render } from "preact";
import { App } from "./App.tsx";
import { serverAccounts } from "./accounts.ts";
import { arrive } from "./arrival.ts";
import { serverTables } from "./server-tables.ts";
import "./style.css";

const arrival = arrive();
render(<App tables={serverTables()} accounts={serverAccounts()} arrival={arrival} />, document.getElementById("app")!);
