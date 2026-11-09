const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

function nodeBinary() {
  const installed = path.join(process.env.ProgramFiles || "C:\\Program Files", "nodejs", "node.exe");
  if (fs.existsSync(installed)) return installed;
  return "node";
}

function startHookProcess(onEvent, log = () => {}) {
  const child = spawn(nodeBinary(), [path.join(__dirname, "hook-host.js")], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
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

module.exports = { startHookProcess, nodeBinary };
