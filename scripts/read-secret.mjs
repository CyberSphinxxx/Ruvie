export async function readSecret() {
  const input = process.stdin;
  if (input.isTTY) {
    try {
      input.setRawMode(true);
    } catch {
      // Ignore if stdin cannot enter raw mode.
    }
  }
  input.setEncoding("utf8");
  input.resume();
  console.log("Waiting for credential on stdin (input is hidden).");
  return new Promise((resolve, reject) => {
    let value = "";
    let settled = false;
    // Strip ANSI CSI escape sequences cleanly so arrow/function keys are ignored.
    const csiPattern = /\u001b(?:\[[0-9;?]*[ -/]*[@-~])?/g;
    const onData = (chunk) => {
      const cleaned = chunk.replace(csiPattern, "");
      for (const ch of cleaned) {
        if (ch === "\u0003") {
          settled = true;
          finish();
          reject(new Error("Cancelled"));
          return;
        }
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          settled = true;
          finish();
          resolve(value.trim());
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (ch.charCodeAt(0) < 32) {
          continue;
        }
        value += ch;
      }
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      finish();
      resolve(value.trim());
    };
    const onError = (err) => {
      if (settled) return;
      settled = true;
      finish();
      reject(err);
    };
    function finish() {
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
      if (input.isTTY) {
        try {
          input.setRawMode(false);
        } catch {
          // Ignore raw mode restore errors on closed/broken TTY handles.
        }
      }
      input.pause();
    }
    input.on("data", onData);
    input.on("end", onEnd);
    input.on("error", onError);
  });
}
