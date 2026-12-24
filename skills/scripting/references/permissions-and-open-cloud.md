# Permissions and Open Cloud

Load before any upload, publish, product or pass change, DataStore or MemoryStore call from Studio, or HTTP request from Luau. Also load when one of them fails with a 401, a 403, "has not been granted", a capability error, "API access is not enabled" or "Access forbidden".

## What gaxia-rbx-tools does through Open Cloud

gaxia-rbx-tools calls Open Cloud from its Node server with the user's own API key. The key comes from environment variables in the process that launches the server, else from the Windows user environment. Only these actions use it:

- **`asset upload`, `asset import`, `animation publish`.**
  - They call the Assets API: `POST /assets/v1/assets`, then poll `/assets/v1/operations/<id>` until done.
  - Env: `ROBLOX_OPEN_CLOUD_API_KEY` and `ROBLOX_OPEN_CLOUD_CREATOR_ID`, plus `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group` for a group (`asset import` into a group's place uses that group by itself).
  - Key scopes: `asset:read` and `asset:write`.
  - Without a key, `animation publish` opens Studio's publish dialog for the user, and `asset import` falls back to an EditableMesh.
- **`monetize list`, `create`, `update`, `check`, `settings`.**
  - They call Developer Products v2, Game Passes v1 and Cloud v2 universes and places.
  - Key scopes: `developer-product:read`/`write`, `game-pass:read`/`write`, `universe.place:write`.
  - Details are in studio-tools §12.
- **Need no key:** `asset search` reads the Creator Store, and `mesh publish` and `build texture` with `publish` upload from inside Studio with `AssetService:CreateAssetAsync` under the user's Studio account.

Everything else Open Cloud offers has **no gaxia-rbx-tools action**: configs and experiments, data stores over the web, bans, secrets, cloud Luau execution, place publishing, thumbnails, badges, notifications, ads, groups. For those:
- the user does it in the Creator Dashboard; or
- the user runs their own script with their own key. Point them to the endpoint's docs page.

Don't build Open Cloud calls in `script run`. The key would travel through tool calls and Studio's output, and turning on `HttpEnabled` trips the `security_settings` check.

## Keys

- **Never print, echo, log, paste or ask for a key in chat.** Don't put one in a file in the repo, a script or a command line. If the user pastes one, tell them to revoke it and set a new one in the environment.
- The server sends the key only in the `x-api-key` header and refuses redirects.
- The key must belong to someone who can edit the experience. Restrict it to that experience in Creator Dashboard → Open Cloud → API Keys.
- **401:** the key is mistyped, deleted or expired. Keys expire after 60 days unused.
- **403:** the key lacks the scope, or isn't allowed for this experience. Name the exact scope.
- **429:** wait for the time it gives.

## Which scope does what

Grouped by what the user would recognize. Names are exact; copy them as written.

- **Read the experience:**
  - `universe:read` (settings, configs);
  - `universe.place:read` (place settings, version history);
  - `universe.analytics:read`;
  - `universe.place.instance:read`.
- **Change the experience:**
  - `universe:write`: settings, configs, experiments, publishing, server restarts;
  - `universe.place:write`: place settings such as server size, version notes;
  - `universe-places:write`: publish a place version;
  - `universe.place.instance:write`.
- **Data:**
  - `universe-datastores.objects:read` and `:update`, and `universe.ordered-data-store.*` (DataStores);
  - `memory-store.*` (MemoryStores);
  - `universe-messaging-service:publish` (cross-server messages).
- **Assets:**
  - `asset:read` and `asset:write` (upload, check an upload);
  - `asset-permissions:write` (share);
  - `creator-store-product:read` and `:write` (list and sell);
  - `universe.thumbnail:read` and `:write`.
- **Money:**
  - `developer-product:*` and `game-pass:*`;
  - `ad.campaign:*` and `ad.billing:read`;
  - `universe.subscription-product.subscription:read`.
- **Players:**
  - `universe.user-restriction:read` and `:write` (bans);
  - `user.user-notification:write`;
  - `user.advanced:read`, `user.social:read`, `user.inventory-item:read`.
- **Groups, events, saves:**
  - `group:read` and `:write`;
  - `group-forum:read`;
  - `universe.event:read` and `:write`;
  - `creator-store-save:read` and `:write`.
- **Security:**
  - `universe.secret:read` and `:write` (names and the public key only, never values);
  - `universe.place.luau-execution-session:read` and `:write` (run Luau in the cloud).

**Sensitive writes:** never bundle them into a general request. Say what each allows and get a clear yes:
- money: products, passes, ads (spends Robux);
- players: bans, notifications;
- security: secrets, cloud Luau;
- publishing and sharing: `universe:write`, `universe-places:write`, `asset-permissions:write`, `creator-store-product:write`.

## Permissions inside Studio (Luau in `script run` or `playtest run`)

- **DataStores** work in Studio only in a published place with "Studio Access to API Services" on (a Security setting in Game Settings).
  - Without it: `403: Cannot write to DataStore from studio if API access is not enabled` or "Studio access to APIs is not allowed". The user turns it on; it is a game setting.
  - Never `require` a DataStore module from `script run` (it hangs); test in `playtest run`.
- **MemoryStores** may fail with a bare `InternalError` when access is off. Report it; don't retry in a loop.
- **MessagingService** runs only on game servers, never in Studio. There is no workaround: say so.
- **HTTP from Luau** needs `HttpService.HttpEnabled`. Changing it trips the `security_settings` check, so it needs the user's OK in this conversation.
- **Plugin-level APIs** (`HeapProfilerService`, `StudioDeviceSimulatorService` and others) can fail from `script run` with a capability or permission error ("lacking capability …"). Report the error; don't look for another route.
- **Uploads**: upload only files the user gave or approved. Never copy or move a user's file to get around a refusal.

## How to behave

1. **Name what's needed before acting:** the scope, setting or toggle, and why.
2. **Probe once with a harmless read.**
   - `monetize list` tests the key and the product and pass scopes.
   - A small `pcall` read tests a DataStore.
   - Report the exact error.
3. **Ask for exactly the missing item.** Give its name and where it lives. After the user confirms, probe again, then continue.
4. **Don't work around a refusal.**
   - Don't start a playtest to do from game code what Studio refused.
   - Don't try another endpoint, domain or execution context to get the same effect.
   - If the user says no, accept it.
5. **Ask before every change to the live game** (publish, price, sale state, server size, experiment), naming the experience and the item.

## Finding an Open Cloud endpoint

1. WebFetch `https://create.roblox.com/docs/cloud/llms.txt`, then the feature page it links (URLs end in `.md`).
2. Each endpoint lists its scopes on a "Scopes:" line.
3. Uploads and some writes return an operation; poll it until it says done.
4. An undocumented body field shows up as an error naming the missing field, one at a time.

## Roblox's own Studio MCP server

Studio also ships an MCP server with an `open_cloud_invoke` tool. It authenticates with a short-lived token per call, limited to the toggles in Assistant Settings → MCP Permissions. That is a different server from gaxia-rbx-tools: its toggles don't affect gaxia-rbx-tools's key, and gaxia-rbx-tools's key doesn't unlock its toggles. If the user runs both, say which one a step uses.
