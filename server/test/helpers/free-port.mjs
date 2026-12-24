// A port for a test to hand to another process, such as a spawned broker or
// server.
//
// Asking the OS for one (listen on 0, read the port, close) leaves a gap
// before the other process binds it. `npm test` runs test files in parallel,
// and another file's listen(0) can take the same port in that gap. The test's
// process then reaches the wrong server: in the broker race test, both racers
// became clients of another file's broker.
//
// listen(0) only hands out ephemeral ports: 32768 and up on Linux, 49152 and up
// on Windows and macOS. So this picks a random port below both and checks that
// it binds.
import net from "node:net";

export function freePort() {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      const port = 20000 + Math.floor(Math.random() * 12000);
      const s = net.createServer();
      s.once("error", () => (++tries < 50 ? attempt() : reject(new Error("no free port in 20000-31999"))));
      s.listen(port, "127.0.0.1", () => s.close(() => resolve(port)));
    };
    attempt();
  });
}
