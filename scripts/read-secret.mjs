export async function readSecret() {
  const input = process.stdin;
  if (input.isTTY) input.setRawMode(true);
  input.setEncoding("utf8");
  input.resume();
  console.log("Waiting for credential on stdin (input is hidden).");
  return new Promise((resolve, reject) => {
    let value = "";
    let settled = false;
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          settled = true;
          finish();
          reject(new Error("Cancelled"));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          settled = true;
          finish();
          resolve(value.trim());
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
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
    function finish() {
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      if (input.isTTY) input.setRawMode(false);
      input.pause();
    }
    input.on("data", onData);
    input.on("end", onEnd);
  });
}
