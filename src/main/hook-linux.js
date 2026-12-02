const { spawn } = require("child_process");
const path = require("path");
const { createInterface } = require("readline");

function linuxHelperPath(file) {
  return path.join(__dirname.replace(/([\\/])app\.asar([\\/])/, "$1app.asar.unpacked$2"), file);
}

function startLinuxHook(onEvent, log) {
  const child = spawn("/usr/bin/python3", [linuxHelperPath("hook-linux.py")], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stopping = false;
  let failed = false;

  function fail(message) {
    if (stopping || failed) return;
    failed = true;
    onEvent({ event: "error", message });
  }

  createInterface({ input: child.stdout }).on("line", (line) => {
    if (stopping) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      log(`invalid Linux hook output: ${line}`);
      return;
    }
    if (message.event === "error") fail(message.message);
    else onEvent(message);
  });
  createInterface({ input: child.stderr }).on("line", log);
  child.stdin.on("error", (error) => fail(`Linux hook connection lost: ${error.message}`));
  child.on("error", (error) => fail(`Could not start Linux knob hook: ${error.message}`));
  child.on("close", (code, signal) => fail(`Linux knob hook stopped (${signal ?? code}). Restart Knob Mod to reconnect.`));

  return {
    send(command) {
      if (!stopping && !failed && child.stdin.writable) {
        child.stdin.write(`${JSON.stringify(command)}\n`);
      }
    },
    uninstall() {
      stopping = true;
      child.stdin.end();
      const timeout = setTimeout(() => child.kill(), 500);
      timeout.unref();
      child.once("close", () => clearTimeout(timeout));
    },
  };
}

module.exports = { startLinuxHook, linuxHelperPath };
