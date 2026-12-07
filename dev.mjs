import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { build, preview } from "vite";

// Complete the first build before serving it. A busy preview port fails here.
await build();
const server = await preview();

// Rebuild with a fresh `vite build` process on every change. Vite's watch mode,
// or a second build() in this process, leaves the `./manifest` expose
// unresolved in remoteEntry.js (@originjs/vite-plugin-federation), so the host
// cannot load the plugin.
const viteBuild = () =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"], { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`vite build exited with ${code}`))));
  });
let timer = null;
let running = false;
let again = false;
async function rebuild() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    await viteBuild();
    console.log(`rebuilt ${new Date().toLocaleTimeString()}; hard-reload care_fe`);
  } catch (error) {
    console.error("build failed:", error?.message ?? error);
  } finally {
    running = false;
    if (again) {
      again = false;
      rebuild();
    }
  }
}
const watcher = watch("src", { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 300);
});
console.log("watching src/ for changes");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    watcher.close();
    server.httpServer.close();
    process.exit(0);
  });
}
