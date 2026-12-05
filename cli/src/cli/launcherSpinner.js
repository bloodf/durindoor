// Native launcher spinner - no external dependency. Bare-Node CommonJS.

/**
 * Create a one-line terminal spinner.
 *
 * Animation happens only when `stdout.isTTY` is truthy: `start()` writes the
 * first frame, then redraws every 80 ms, and `stop()` returns the cursor to
 * column 0 and erases the line. `isTTY` is read on every call.
 *
 * Each spinner owns its frame index and interval handle; nothing is shared
 * between instances. The frame index survives `stop()`. Calling `start()` twice
 * without a `stop()` leaves the first interval running.
 *
 * Methods use `this`, so call them on the returned object. Only `start()`
 * returns the spinner; `stop()`, `succeed()` and `fail()` return undefined.
 * `succeed()` and `fail()` print through `console.log` on TTY and non-TTY alike.
 *
 * @param {string} text Text shown after the frame, fixed for the spinner's life.
 * @param {object} [ports] Test seams. Launcher callers pass `text` only. Each
 *   omitted port falls back to the Node global, looked up at the time of use.
 * @param {{ isTTY?: boolean, write(chunk: string): unknown }} [ports.stdout]
 *   Defaults to `process.stdout`.
 * @param {(callback: () => void, ms: number) => unknown} [ports.setInterval]
 *   Must return a truthy handle, or `stop()` will not clear it.
 * @param {(handle: unknown) => void} [ports.clearInterval]
 * @returns {{ start(): object, stop(): void, succeed(msg: string): void, fail(msg: string): void }}
 */
function createSpinner(text, ports = {}) {
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let i = 0;
  let interval = null;
  const stdout = () => ports.stdout ?? process.stdout;
  return {
    start() {
      if (stdout().isTTY) {
        stdout().write(`\r${frames[0]} ${text}`);
        const redraw = () => {
          stdout().write(`\r${frames[i++ % frames.length]} ${text}`);
        };
        interval = ports.setInterval ? ports.setInterval(redraw, 80) : setInterval(redraw, 80);
      }
      return this;
    },
    stop() {
      if (interval) {
        if (ports.clearInterval) ports.clearInterval(interval);
        else clearInterval(interval);
        interval = null;
      }
      if (stdout().isTTY) {
        stdout().write("\r\x1b[K");
      }
    },
    succeed(msg) {
      this.stop();
      console.log(`✅ ${msg}`);
    },
    fail(msg) {
      this.stop();
      console.log(`❌ ${msg}`);
    }
  };
}

module.exports = { createSpinner };
