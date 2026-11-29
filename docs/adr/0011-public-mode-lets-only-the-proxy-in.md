# Public mode lets only the fronting proxy in

The same Server can be reached from the internet for a Public Session, through a fronting proxy that holds the public TLS certificate and forwards to the Server over HTTPS (issue #16). Setup: [public-mode](../public-mode.md).

**HTTPS, the proxy's certificate or nothing.** `MODE=public` serves HTTPS with the origin certificate (`TLS_CERT`, `TLS_KEY`) and asks every client for a certificate signed by the proxy's CA (`TLS_CLIENT_CA`): `requestCert` and `rejectUnauthorized`. A connection without one ends in the TLS handshake, before any request is read. So someone who finds the Server's address and skips the proxy gets nothing, not even the editor page. The socket's `wss://` upgrade comes in on the same port, through the same handshake. Dev mode stays plain HTTP on loopback.

**The visitor in the logs.** Behind the proxy every connection comes from the proxy, so `remoteAddress` names the proxy. The proxy appends the address it saw to `X-Forwarded-For`, and the Server logs the last entry: whatever came before it, the visitor could have written. The Server trusts that header only in public mode, where the client certificate proves the proxy sent it. Dev mode logs `remoteAddress`. The Server logs who joins a Post and who sends a token that is not the Share Link's, on `/api/auth` and on `/ws/`. The address is for reading logs, and nothing is decided by it.

**What a caching proxy may keep.** A proxy that caches serves its copy to anyone who asks, without the preview's cookie ([ADR 0010](0010-token-opens-the-socket-a-cookie-the-preview.md)), and it can serve an old copy after a new build. So:

- The editor's script is `/main-<hash>.js`, the first 16 hex digits of the SHA-256 of `dist/client/main.js`, with `Cache-Control: public, max-age=31536000, immutable`. The Server reads and hashes the bundle at each request, so `pnpm build:client` needs no restart. Another name answers `404`, and `/main.js` is a site path now.
- The editor page (`/p/<post-id>`) has `Cache-Control: no-cache`, because it names the current script.
- Every answer proxied from the site's Eleventy has `Cache-Control: private, no-cache`, whatever the dev server sent. Its files, the drafts' images included, never land in a shared cache. Its static files come with no `Cache-Control` at all, and a CDN caches files with those extensions by default.

**The domain.** `PUBLIC_URL` is the `https://` address the proxy serves. It starts the printed Share Link, and its hostname goes to the site's Eleventy as `allowedHosts`: Dev Server 3 refuses a live reload whose `Host` is a domain name it was not told of ([ADR 0009](0009-preview-is-the-sites-own-eleventy.md)).

**No `Origin` check, again.** ADR 0010 asked to reconsider it before public mode, because sibling subdomains of the editor's domain are the same site and their pages' requests carry a `SameSite=Strict` cookie. It stays out:

- CORS keeps a sibling page from reading any answer.
- The site's live reload refuses an `Origin` other than its `Host` on its own (Dev Server 3).
- `/ws/` needs the token, which no cookie carries.
- Nothing the cookie opens changes anything: the dev server serves files, and only the Server writes the Post file, from Steps sent with the token.

What a sibling page can still do is frame the preview or load a site file as a script, a stylesheet or an image. Reading the file's content stays out of its reach.

## Considered Options

- **esbuild's `[hash]` in the output name**: rejected. Each build leaves another file in `dist/client/`, and the Server would still have to find the current one.
- **A query string (`/main.js?v=<hash>`)**: rejected. Some caches ignore the query string.
- **The proxy's own visitor header (such as `CF-Connecting-IP`)**: rejected. Each proxy names it differently. The last `X-Forwarded-For` entry is the same address from any proxy that appends to it.
- **A bypass rule in the proxy's cache settings**: rejected. It works only for whoever remembers to set it. The headers go with the Server.
- **A tunnel (an outbound connection to the proxy, no port open at the router)**: left for later. It would make the port forward unnecessary, but the handshake check above already keeps out everyone but the proxy.

## Consequences

- A proxy that hands every customer the same client certificate proves "came through that proxy", not "came through my account". Someone who points their own domain at the Server's address through the same proxy gets through the handshake. From there they still need the Share Link's token for the Post, and the cookie for the preview. A CA of one's own for the client certificate closes this. The setup doc says how.
- A proxy that sets `X-Forwarded-For` instead of appending to it still logs right. One that strips it logs `-`.
- `node --watch` (`pnpm dev`) restarts on any change to the Server's code, also in public mode, and a restart ends every Share Link (ADR 0010).
- Seam 3 drives Chrome over plain HTTP only. That the preview's cookie holds in Safari over HTTPS is checked by hand, when a Public Session opens.
- A tab that loaded the page before a rebuild asks for the old script name and gets `404`. Reloading the page fixes it.
- The test of the handshake needs the `openssl` command, which comes with macOS and with the CI's Ubuntu image.
