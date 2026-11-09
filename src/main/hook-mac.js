const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function helperPath(log) {
  const dir = path.join(__dirname, "../../bin");
  const out = path.join(dir, "mac-hook");
  const source = path.join(__dirname, "mac-hook.swift");
  fs.mkdirSync(dir, { recursive: true });
  const stale = !fs.existsSync(out) || fs.statSync(source).mtimeMs > fs.statSync(out).mtimeMs;
  if (!stale) return out;
  log("compiling Mac volume helper");
  const result = spawnSync("swiftc", ["-O", "-o", out, source], { encoding: "utf8" });
  if (result.status !== 0 || !fs.existsSync(out)) {
    throw new Error((result.stderr || result.stdout || "swiftc failed").trim());
  }
  return out;
}

function startMacHook(onEvent, log = () => {}) {
  let child;
  try {
    child = spawn(helperPath(log), [], { stdio: ["pipe", "pipe", "pipe"] });
  } catch (error) {
    log(`mac hook failed: ${error.message}`);
    onEvent({ event: "error", message: error.message });
    return { send() {}, uninstall() {} };
  }

  let buffer = "";
  let dead = false;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line));
      } catch (error) {
        log(`hook output ignored: ${error.message}`);
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => log(String(chunk).trim()));
  child.on("exit", (code) => {
    dead = true;
    log(`hook process exited (${code})`);
  });
  child.on("error", (error) => log(`hook process error: ${error.message}`));

  return {
    send(command) {
      if (dead || !child.stdin.writable) return;
      child.stdin.write(`${JSON.stringify(command)}\n`);
    },
    uninstall() {
      if (dead) return;
      this.send({ cmd: "quit" });
      const killer = setTimeout(() => child.kill(), 400);
      child.once("exit", () => clearTimeout(killer));
    },
  };
}

module.exports = { startMacHook, helperPath };
