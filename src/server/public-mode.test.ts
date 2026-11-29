// Public mode: HTTPS that only the fronting proxy, with its client certificate, gets through (ADR 0011).
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { createPostCatalog } from "./post-catalog.ts";
import { startServer } from "./server.ts";

let dir: string;
let server: Awaited<ReturnType<typeof startServer>>;
let port: number;
const pem: Record<string, Buffer> = {};
// Who the proxy says the visitor is: it appends the address it saw to what the visitor sent.
const forwarded = { "x-forwarded-for": "203.0.113.9, 198.51.100.7" };

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "collabtron-tls-"));
  const openssl = (...args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1"];
  // The proxy's CA and the client certificate it signs; someone else's; the Server's origin certificate.
  openssl("req", "-x509", ...key, "-keyout", "ca.key", "-out", "ca.pem", "-subj", "/CN=proxy CA");
  openssl("req", "-new", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "proxy.key", "-out", "proxy.csr", "-subj", "/CN=proxy");
  openssl("x509", "-req", "-in", "proxy.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-out", "proxy.pem", "-days", "1");
  openssl("req", "-x509", ...key, "-keyout", "other.key", "-out", "other.pem", "-subj", "/CN=other");
  openssl("req", "-x509", ...key, "-keyout", "origin.key", "-out", "origin.pem", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1");
  for (const name of ["ca.pem", "proxy.pem", "proxy.key", "other.pem", "other.key", "origin.pem", "origin.key"]) pem[name] = await readFile(join(dir, name));

  await mkdir(join(dir, "posts", "lorem-ipsum"), { recursive: true });
  await writeFile(join(dir, "posts", "lorem-ipsum", "index.md"), "Ipsum\n");
  const catalog = await createPostCatalog(join(dir, "posts"), ["lorem-ipsum"]);
  server = await startServer({ host: "127.0.0.1", port: 0, catalog, tls: { cert: pem["origin.pem"], key: pem["origin.key"], ca: pem["ca.pem"] } });
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await server?.close();
  await rm(dir, { recursive: true, force: true });
});

const proxy = () => ({ cert: pem["proxy.pem"], key: pem["proxy.key"], ca: pem["origin.pem"] });

function send(path: string, client: { cert?: Buffer; key?: Buffer }, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<number>((resolve, reject) => {
    request({ host: "127.0.0.1", port, path, method, headers, ca: pem["origin.pem"], ...client }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    })
      .on("error", reject)
      .end();
  });
}

test("serves the editor over HTTPS to the proxy, with its client certificate", async () => {
  expect(await send("/p/lorem-ipsum", proxy())).toBe(200);
});

test("refuses, in the TLS handshake, a connection with no client certificate or one the proxy's CA did not sign", async () => {
  await expect(send("/p/lorem-ipsum", {})).rejects.toThrow();
  await expect(send("/p/lorem-ipsum", { cert: pem["other.pem"], key: pem["other.key"] })).rejects.toThrow();
});

test("the socket works over the same port, and the log names the visitor the proxy forwarded, not the proxy", async () => {
  const logged = vi.spyOn(console, "log").mockImplementation(() => {});
  expect(await send("/api/auth", proxy(), { ...forwarded, authorization: "Bearer wrong" }, "POST")).toBe(403);
  const socket = new WebSocket(`wss://127.0.0.1:${port}/ws/lorem-ipsum`, { ...proxy(), headers: forwarded });
  socket.on("open", () => socket.send(JSON.stringify({ type: "auth", token: server.token })));
  const first = await new Promise<string>((resolve) => socket.once("message", (data) => resolve(data.toString())));
  socket.close();

  expect(JSON.parse(first).type).toBe("init");
  const lines = logged.mock.calls.map(([line]) => String(line));
  expect(lines).toContainEqual(expect.stringMatching(/ 198\.51\.100\.7 refused: not this Server's Share Link$/));
  expect(lines).toContainEqual(expect.stringMatching(/ 198\.51\.100\.7 joined lorem-ipsum$/));
  logged.mockRestore();
});
