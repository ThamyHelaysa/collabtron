# Public mode

How to open a Public Session: the editor reachable from the internet, so a Collaborator elsewhere can open the Share Link. Why it works this way: [ADR 0011](adr/0011-public-mode-lets-only-the-proxy-in.md).

Placeholders: `<collab.example.com>` is the editor's domain name, `<port>` the port the Server listens on, `/path/to/…` files on the machine that runs the Server.

## What you need

- **A fronting proxy** in front of the domain: a reverse proxy or CDN that serves the public HTTPS certificate, forwards to the Server over HTTPS, and passes WebSocket upgrades.
- **An origin certificate** for `<collab.example.com>`, with its key: the certificate the Server shows the proxy. Many proxies issue one. Set the proxy to check it (often called "strict").
- **The CA of the proxy's client certificate**: the proxy shows a client certificate when it connects to the Server, and the Server accepts no other. Some proxies call this "authenticated origin pulls". Their shared certificate proves a connection came through that proxy, not through your account. If the proxy accepts a client certificate you upload, create your own CA and certificate for it:

  ```sh
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 -subj "/CN=collabtron proxy CA" -keyout /path/to/proxy-ca.key -out /path/to/proxy-ca.pem
  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj "/CN=collabtron proxy" -keyout /path/to/proxy-client.key -out /path/to/proxy-client.csr
  openssl x509 -req -days 3650 -in /path/to/proxy-client.csr -CA /path/to/proxy-ca.pem -CAkey /path/to/proxy-ca.key -out /path/to/proxy-client.pem
  ```

  Upload `proxy-client.pem` and its key to the proxy. Give the Server `proxy-ca.pem`. Keep `proxy-ca.key` offline.
- **A port forward** from the router's port 443 to `<port>` on the machine that runs the Server, open only during a Public Session.

Keep keys out of the repository (`.gitignore` already lists `*.pem`, `*.key`, `*.crt` and `certs/`), and readable by you alone: `chmod 600 /path/to/*.key`.

## The env file

```sh
MODE=public
# Every interface: the router forwards to this machine. Only the proxy gets past the TLS handshake.
HOST=0.0.0.0
PORT=<port>
PUBLIC_URL=https://<collab.example.com>
TLS_CERT=/path/to/origin.pem
TLS_KEY=/path/to/origin.key
TLS_CLIENT_CA=/path/to/proxy-ca.pem
SITE_DIR=/path/to/site
POSTS_DIR=/path/to/site/src/posts
```

`PUBLIC_URL` starts the Share Link the Server prints. The site's Eleventy also needs its hostname, or its live reload refuses the preview.

## The proxy's settings

- WebSockets on. The Server sends a heartbeat every 30 s, so a proxy that drops idle connections after about 100 s keeps them.
- The origin's cache headers respected. The Server marks the editor's script as cacheable forever and everything else as not to be kept by a shared cache. A rule that caches everything would serve the site's pages without the cookie.
- `X-Forwarded-For` added to or appended to. The Server logs its last entry as the visitor.
- Optional: firewall rules on the editor's domain, such as rate limits.

## Open a Public Session

1. Open the router's port forward.
2. Start the Server: `corepack pnpm dev <post-id>`. It prints `Share Link: https://<collab.example.com>/p/<post-id>#token=…`.
3. From a phone on mobile data, not your Wi-Fi: open the Share Link. Check that the editor says "Connected" and that the preview shows the Post. Also open `https://<your public IP>`: the connection must fail.
4. Open the Share Link in Safari once too, if a Collaborator might use it: over HTTPS its preview should work, unlike in dev mode. Nothing automated checks this.
5. Send the Share Link to the Collaborator, over a private channel. Anyone with it can edit the Post.

The terminal logs each Collaborator who joins and each wrong token: `<time> <visitor address> joined <post-id>`.

## Close it

1. Ctrl-C in the Server's terminal. It saves what is pending first. The Share Link stops working, since a new start makes a new token.
2. Close the router's port forward.
3. From mobile data: `https://<collab.example.com>` must show the proxy's error that the origin is unreachable.

A change to the Server's code while it runs restarts it (`node --watch`). That also ends the Share Link: send the new one.
