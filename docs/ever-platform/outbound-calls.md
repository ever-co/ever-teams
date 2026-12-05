<!-- markdownlint-disable MD013 MD043 -->

# Outbound calls of the Ever Platform features (Ever Teams web app)

Every call the optional Ever Platform features of the Ever Teams web app can make, with what it carries and
what switches it off. With `EVER_STATS_ENABLED=false` and `NEXT_PUBLIC_EVER_CONNECT_ENABLED` unset, the web
app makes none of calls 1 to 6: the [egress audit](../../tools/egress-audit/README.md) proves it on every change,
from the web server and from the UI in a real browser. Call 7 is not behind those settings because it never
leaves the installation: it asks the Gauzy API the app is configured with, and nothing else.

| # | Call | Made by | When | To | Carries | Switched off by |
|---|---|---|---|---|---|---|
| 1 | Anonymous usage report | Web server | Once a day (see [anonymous-usage-statistics.md](anonymous-usage-statistics.md)) | `POST <EVER_STATS_API_URL>/v1/stats/reports` (default `https://api.ever.co`) | The report, signed (`Ever-Stats-Key`, `Ever-Stats-Signature`, `Ever-Stats-Key-Id`); no cookie, no credential | `EVER_STATS_ENABLED=false`; the operator's switch; the Gauzy API's statistics off or unpaired |
| 2 | Statistics state | Web server | Before every report | `GET <GAUZY_API_SERVER_URL>/api/ever-stats/state`: the Gauzy API this app is configured with, never an Ever service unless that is the API you configured | Nothing (no credential) | `EVER_STATS_ENABLED=false` |
| 3 | Statistics settings | Web server, for a signed-in team manager on *Settings → Team* | When the settings open, or the operator switches | `GET /api/ever-stats/status`, `GET /api/ever-stats/last`, `PUT /api/ever-stats/enabled` on the Gauzy API | The person's own token and tenant; `{"enabled": true \| false}` | `EVER_STATS_ENABLED=false` |
| 4 | Connection health | The browser of a signed-in team manager (or the web server's `/api/ever-connect` routes, when the browser reaches the API through this app) | When *Settings → Team* opens, at most every 5 minutes | `GET /api/ever-connect/health` on the Gauzy API | The person's own token and tenant | `NEXT_PUBLIC_EVER_CONNECT_ENABLED` unset (the default): never asked |
| 5 | Connection parts | The same | While *Settings → Team* shows them | The Gauzy API's organization routes: `GET /api/ever-connect/{status,integrations,entitlement,audit}`, `POST /api/ever-connect/links`, `DELETE /api/ever-connect/links/{id}`, `POST /api/ever-connect/integrations/{key}/consent-url`, `POST /api/ever-connect/integrations/refresh`, `PUT /api/ever-connect/integrations/{key}` `{"enabled": false}`, `POST /api/ever-connect/entitlement/refresh` | The person's own token and tenant; a link code; the switch of one integration | `NEXT_PUBLIC_EVER_CONNECT_ENABLED` unset; the Gauzy API's `health` answering 404 or 401 |
| 6 | App Launcher | The web server's `/api/ever-connect` routes, for a page of this app (the browser marks it same-origin) | When a page asks for the launcher's apps | `GET /api/ever-connect/launcher/config`, `GET /api/ever-connect/launcher/apps?organizationId=` on the Gauzy API | The person's own token and tenant; this app's origin (`NEXT_PUBLIC_WEB_APP_URL`, else the request's), which the Gauzy API must list in `EVER_APP_LAUNCHER_ORIGINS` | `NEXT_PUBLIC_EVER_CONNECT_ENABLED` unset; the Gauzy API's App Launcher off (its routes answer 404) |
| 7 | Licence summary | The web server's `GET /api/licence-summary` route, for a signed-in workspace administrator (the `ADMIN` and `SUPER_ADMIN` roles); the browser asks that route only | When a page of the app opens, at most every 5 minutes | `GET /api/ever-connect/licence-summary` on the Gauzy API | The person's own token and tenant, and nothing else | Never asked for anyone who is not a workspace administrator, on a demo deployment (`NEXT_PUBLIC_DEMO=true`), or on a deployment Ever operates (`EVER_INSTALL_SOURCE=cloud`, a Gauzy API on one of Ever's domains, or a request that arrives on one of Ever's domains: the route then answers without asking). A Gauzy API without the route answers 404 and nothing is shown |

Notes:

- Call 7 only informs. A self-hosted workspace works in full with no account, no licence and no connection,
  for any number of members: nothing in the app reads the summary to refuse, disable or limit anything. Its
  administrators see one dismissible notice when the workspace has more members than its licence covers (or
  more than a licence includes, when it has none), and a read-only *Licence* section in *Settings → Workspace*.
- Whether Ever operates the deployment is never read from `NEXT_PUBLIC_WEB_APP_URL` or the branding links:
  their defaults name Ever's hosted app, on a self-hosted installation too (`docker-compose.yml`). Such an
  installation asks its own Gauzy API, which says "cloud" itself where Ever operates it. The address of the
  Gauzy API does count, because it is where the request would really be sent.
- The summary may name addresses on Ever's sites (to add members, to see the licences). The web server keeps
  an address only when it is `https` on `ever.co`, `gauzy.co`, `ever.team` or `ever.works`, and drops any
  other: its action is then not offered, and the app writes no address of its own in its place. The app shows
  an address as text, with a button that copies it and a button that opens it, never as a link, image or form
  target: no page of a self-hosted app refers to an Ever host because of it, and the browser requests nothing
  from one while the page is only shown.
- *Open*, beside that address in the *Licence* section, opens it in a new tab when a person presses it, and at
  no other time. The new tab gets no handle on the app's page and is not told which page it was opened from;
  the address carries no token and no e-mail address.
- Calls 2 to 7 go to the Gauzy API the web app already uses for everything else. The web app never calls Ever
  Platform for the connection: the Gauzy API does, under its own switches (see the Gauzy documentation of
  its Ever Platform plugin). The browser never talks to an Ever Platform host.
- The Gauzy API answers calls 2 and 4 only when it declares that it serves Ever Teams
  (`EVER_STATS_SERVES=gauzy,teams` in its environment); otherwise they answer 404 and the web app stays
  silent and hides the connection parts.
- `health` is asked only for a signed-in person, with that person's own token: a signed-out visitor never
  causes it.
- *Manage in Ever Platform* opens the consent page the Gauzy API returns for that integration; the link carries
  no token and no e-mail address.
- The `/api/ever-connect/*` routes of this app forward only the organization routes above (their methods,
  their query parameters and body fields), to the configured Gauzy API only. The installation's own routes
  (connecting, disconnecting, the operator's policy and public address) are never forwarded: they belong to
  the Gauzy API's own settings.

## Operator opt-ins

Features older than the Ever Platform settings that can reach an Ever host stay off in the default
configuration and are listed here with the setting that turns them on. They are also listed in
[`tools/egress-audit/optin-hosts.json`](../../tools/egress-audit/optin-hosts.json).

| Feature | Host | Turned on by |
|---|---|---|
| The hosted Gauzy API as the app's backend (everything the app does goes to its Gauzy API; this is the one used when none is configured, with a warning on a production server) | `api.ever.team` | `GAUZY_API_SERVER_URL` and `NEXT_PUBLIC_GAUZY_API_SERVER_URL` unset, or set to it (as `.env.docker` does) |
| Default cookie domain of the hosted app (a cookie attribute, used only when the app is served under it; never a request) | `ever.team` | `NEXT_PUBLIC_COOKIE_DOMAINS` unset |

Branding links rendered by default (the company, app, terms and privacy links) point at Ever's sites until
`COMPANY_LINK`, `APP_LINK`, `TERMS_LINK` and `PRIVACY_POLICY_LINK` are set (or emptied, for the optional
ones). They are links a person may follow, never requests the app makes, and they are listed in
[`tools/egress-audit/ui-baseline.json`](../../tools/egress-audit/ui-baseline.json), which may only shrink.

The demo sign-in presets of a demo deployment (`NEXT_PUBLIC_DEMO=true`) are not in the client code: the
server publishes them to the page, from `NEXT_PUBLIC_DEMO_ACCOUNTS` or, unset, the accounts of the Gauzy
demo seed.

The web app also loads one third-party image set by default, which the audit allows by name
(`allowed_external_hosts`): country flags from `purecatamphetamine.github.io` (the phone number field). It is
not an Ever service. Placeholder images come from the Gauzy API's own `/api/placeholder/<w>x<h>/<hex>` route.
