export async function readSecret() {
  const input = process.stdin;
  if (input.isTTY) input.setRawMode(true);
  input.setEncoding("utf8");
  input.resume();
  console.log("Waiting for credential on stdin (input is hidden).");
  return new Promise((resolve, reject) => {
    let value = "";
    const onData = (chunk) => {
      if (chunk.includes("\u0003")) {
        finish();
        reject(new Error("Cancelled"));
        return;
      }
      value += chunk;
      if (/[\r\n]/.test(value)) {
        finish();
        resolve(value.trim());
      }
    };
    function finish() {
      input.removeListener("data", onData);
      if (input.isTTY) input.setRawMode(false);
      input.pause();
    }
    input.on("data", onData);
  });
}
