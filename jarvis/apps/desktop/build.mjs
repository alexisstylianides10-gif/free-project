// Builds the agent for every computer it runs on, side by side, into the web app's public files.
import { spawn } from "node:child_process";

const build = (GOOS, GOARCH, name) => new Promise((ok, no) => spawn("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", `../web/public/${name}`, "."], { stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0", GOOS, GOARCH } })
  .on("error", no).on("exit", (code) => (code ? no(new Error(`${name} failed to build`)) : ok())));
await Promise.all([build("windows", "amd64", "jarvis-agent.exe"), build("darwin", "arm64", "jarvis-agent-mac-arm64"), build("darwin", "amd64", "jarvis-agent-mac-x86_64")]);
