const { spawn } = require("child_process");
const electron = require("electron");

const args = process.argv.slice(2);
if (process.platform === "linux" && process.env.DISPLAY && !args.some((arg) => arg.split("=")[0] === "--ozone-platform")) {
  // Chromium picks its display backend before Electron loads the app.
  args.unshift("--ozone-platform=x11");
}

const child = spawn(electron, [".", ...args], { stdio: "inherit" });
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1);
});
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
