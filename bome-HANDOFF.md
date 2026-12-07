# bome — Project Handoff for the Next AI
*State as of 2026-11-08. Read everything before changing anything. Written by the previous AI assistant so the project does not break.*

## 0. How to work with this user
- **Reply in Persian (Farsi).** All end-user UI text is Persian, RTL. Code and comments may be English.
- The user chats from a **phone**: lead with the answer, keep replies short, use lists for how-to steps, **ask at most one question per reply**, and **answer every numbered point** they raise (they got upset when a reply was left unanswered).
- Not an expert coder: wants **ready-to-use files (zip)**, exact click-by-click steps, copy-paste commands.
- Environment: Windows 7, old Chrome, **Arduino IDE 1.8.19 + ESP32 core 2.0.16**, Samsung J6 2018 phone (~360 CSS px) for UI checks, no desktop DevTools. Feedback arrives as **screenshots**.
- Context: the **product's market is Iran**, but **the user personally is not in Iran** (develops from abroad; Google/jsDelivr are probably reachable for them, not for end users). For the device use `ntp.time.ir`; international internet may be down (local hotspot mode must work); Google and jsDelivr may be slow or blocked; hosting is **Runflare** (Iranian PaaS).
- Be honest about what was **tested vs not**. The previous AI had no real browser, no phone, no ESP toolchain and no network in its sandbox.
- **Never store or repeat secrets** (broker passwords, generated keys). The user holds them. Test credentials that appeared in the chat are intentionally NOT copied here.

## 1. Product and vision
- **bome**: commercial smart timer, single relay, ESP-based, clock (RTC), schedules, remote control over the internet (MQTT) **and** local control through the device's own hotspot. Goal: first commercial product, then a family: smart sockets (1/2/4 ch), PIR alarm, smoke/flame, temperature/humidity, aquarium (heater + light with DS18B20, feeder, light), 3-channel evaporative-cooler switch.
- Test hardware: **ESP32 WROOM**; relay GPIO18 (**active-low** module), push button GPIO23 (INPUT_PULLUP to GND), LED GPIO2, I2C SDA21/SCL22 for **DS1307**. The user insists on DS1307 (DS3231 would be better). DS1307 modules often pull SDA/SCL up to 5 V: remove those pull-ups or level-shift and use 3.3 V pull-ups. Final target had been **ESP8266-12F** (GPIO12 relay, GPIO13 button, GPIO4/5 I2C, GPIO14 LED) — see section 9: **ESP8266 cannot protect its firmware**.
- Current draw about 150-170 mA with relay on, peaks near 400 mA (an HLK-PM01 5 V/3 W module is enough). PCB floorplans (SVG, placement only, no DRC) are in `bome-pcb/` (A: 110x42 long board; B: two floors 60x44 + 70x44). They are not production files.

## 2. Evolution (why things are the way they are)
1. Started with **Tasmota** on ESP32/ESP-01 + Mosquitto on Runflare + a static web app (MQTT.js over WebSocket). Per-device username/password idea; schedules through Tasmota Timer; clock sync; PIR rules (many dead ends, see section 10).
2. New product **bome**: single-relay timer. An aquarium idea was dropped. Web app v1 to v3: multi-device, offline detection, multi-schedule with conflict rule, framed sections, help dialogs.
3. **Tasmota abandoned** for bome: custom **ESP32 Arduino firmware** (captive portal, exclusive hotspot/Wi-Fi modes, Tasmota-compatible command protocol so the app kept working).
4. The web app became a **"super app"**: bottom navigation, accounts, store, support tickets, admin panel, device-type registry, QR add, a secured server, EMQX per-user ACL, derived device secrets, WebSocket tunnel.

## 3. Repository layout (previous sandbox: `/mnt/user-data/outputs/`; the zip `bome-super-app.zip` = `bome-server/`)
| Path | Purpose |
|---|---|
| `bome-server/server.js` | Single-file Node >=22.13 backend, no npm deps: API, SQLite (`node:sqlite`), static hosting of `public/` and `admin/`, EMQX hooks, WebSocket tunnel |
| `bome-server/test.js` | 126 checks (auth, lockout, vault, admin, store, tickets, types, EMQX hooks, device codes, WS tunnel, CORS, Google token verification) |
| `bome-server/types.default.json` | 8 seeded device types (used only when the DB is empty) |
| `bome-server/Dockerfile`, `package.json`, `README.md` | Deploy (Docker, port 3000), env table, EMQX steps, firmware-protection notes |
| `bome-app/index.html, style.css, app.js, control.js` | User app sources (shell + control module) |
| `bome-app/build.py` | Build pipeline (section 6) |
| `bome-admin/index.html, admin.css, admin.js` | Admin panel sources |
| `bome-esp32/bome-esp32.ino, device_config.h, webpage.h` | Firmware; per-device secrets file; generated gzip local page |
| `bome-tests/ctl_test.js, e2e.js` | Fake-DOM / fake-MQTT test harnesses (section 8) |
| `bome-pcb/*.svg` | PCB floorplans and BOM |
| `aquarium-app/index.html` | Early prototype, obsolete |

## 4. Device firmware (`bome-esp32.ino`, Arduino ESP32 core 2.0.16)
- Libraries: WiFi, WebServer, DNSServer, Preferences (NVS), **PubSubClient** (the user's version is old: **no `setBufferSize` / `setSocketTimeout`**, so the firmware uses `#define MQTT_MAX_PACKET_SIZE 1024` and `MQTT_SOCKET_TIMEOUT 4` before the include), Wire, SNTP (`esp_sntp.h`).
- Secrets come from **`device_config.h`** (`DEV_ID`, `DEV_MQTT_PASS`, `DEV_AP_PASS`), generated by the admin panel. MQTT username = `DEV_ID`; **topic base = `DEV_ID` only** (no password in topics). Broker host/port constants are `MQ_HOST` / `MQ_PORT` (plain TCP, for example 1883 on EMQX). `RELAY_ACTIVE_LOW = true`.
- **Two exclusive modes** (never both: the ESP32 radio was unstable with AP+STA). *Wi-Fi mode* = STA + MQTT. *Hotspot mode* = AP only (SSID = `DEV_ID`, password `DEV_AP_PASS`, channel 1, DNS `*` -> 192.168.4.1 captive portal, web server serving the gzip'd control page). Entering the hotspot: **scan first** (in STA mode), then AP only. A short temporary AP+STA is used only for a manual re-scan or the Wi-Fi connection test.
- `ToWifi` runs a **preflight** (Wi-Fi, internet, MQTT) and only then leaves the hotspot; failures return a Persian message and the device stays in the hotspot. Button: short press (<2 s) toggles the relay; **holding 3 s toggles the mode** (leaving the hotspot only if a Wi-Fi network is saved). Serial `a` does the same. Optional `AutoBack` (default off) returns to Wi-Fi when no phone has been connected for N minutes (1-120).
- A Wi-Fi change over MQTT is safe: on failure the firmware **reverts** to the previous network (credentials are committed only after MQTT works, when not in hotspot).
- Time: RTC DS1307 (0x68) read at boot, SNTP (`ntp.time.ir`, `pool.ntp.org`), TZ `<+0330>-3:30`, RTC rewritten hourly after a sync. `Time 0` runs a real **TimeSync** (checks Wi-Fi, DNS/TCP internet, waits for the SNTP callback, reports a Persian error).
- NVS keys: `rly, tOn, tm (blob of 16 slots), ssid, pass, name, ab, abm`. Changing the `Tm` struct size resets stored timers (by design).
- LED: fast blink = hotspot, solid = MQTT connected, slow blink otherwise. LWT `tele/<ID>/LWT` = `Online` / `Offline` (retained).

## 5. Protocol (Tasmota-compatible; the app depends on it, do not change casually)
MQTT: `cmnd/<ID>/<Command>` with payload = argument; replies on `stat/<ID>/RESULT` (JSON); status on `tele/<ID>/LWT`. Local hotspot page: `POST /api/cmd` (form fields `c`, `a`) returns a **JSON array** of the same replies (`State`, `AllTimers`, `WifiStatus` polls do not extend hotspot activity).

Commands (case-insensitive): `POWER|POWER1` (ON/OFF/TOGGLE), `State`, `Timer1..16` (JSON to set, empty to query), `AllTimers`, `Timers 1|0`, `Time <ISO>|0`, `Backlog a; b` (split on `;`), `Trigger <n>`, `Hotspot ON|OFF`, `WifiScan [1]`, `WifiSet {"s":..,"p":..}`, `WifiStatus`, `WifiForget`, `ToWifi`, `TimeSync`, `Name`, `AutoBack {"on":..,"min":..}`, `Restart`.

`State` reply: `{Time (local ISO), POWER, AP, Name, Ssid, AB, ABm}`.

**Timer JSON:** `Enable, Mode(0), Time "HH:MM", Window, Days "1111111"` (7 characters, **index 0 = Sunday**; the UI shows Saturday first), `Repeat, Output(1), Action (0 off / 1 on / 2 toggle), Pm, Op, Cl, Lop, Rt` (Op and Cl in seconds).

**Slot pairing:** 16 timers = 8 schedules. Schedule *i* = `Timer(2i+1)` (start, Action 1, holds Pm/Op/Cl/Lop) + `Timer(2i+2)` (end, Action 0). If end < start (overnight) the end slot's Days are **rotated +1 day**.

**Pm modes in the firmware:** 0 normal on/off; 1 timer: on for Op then off (Rt re-trigger: 0 ignore, 1 restart, 2 stop); 2 wait Cl then on for Op (legacy); 3 cycle Op on / Cl off, Lop times (0 = until re-trigger or end time); 4 window then extra Op (legacy); 5 automatic cycle during the window. The **UI only produces 0, 1, 3, 5**: kind `local` -> 0; kind `timer` without repeat -> 1; repeat with n>0 -> 3; repeat with n=0 (until end time) -> 5. The XY-J02 delay-relay module inspired these modes; the user later found a J02-style UI confusing, hence the simpler two kinds. Timed runs never write flash (only manual relay changes do).

## 6. Web app architecture and build
- **Shell `app.js`** (+ `index.html`, `style.css`): fixed raised bottom bar, order right to left: Profile, Store, **round `b` Home**, Settings, Support. Pages: home (news/banners, grouped devices, add device with **QR** scan via BarcodeDetector or lazily loaded jsQR), store (products, "new" badge and dot, purchase request), profile (email/password, Google sign-in if configured, sync, change/delete account), settings (guide, groups, export/import, cache), support (Telegram/Bale/phone links + tickets).
- **Control module `control.js`** is the *only* file that should change for new device features. Contract: `BomeControl.mount(el)`, `setBroker({url,username,password})` (refreshes the token on the live client and on `reconnect`), `setTypes(list)`, `track(devices)`, `open(id)`, `close()`, `verify(dev, cb)`, callbacks `onStatus / onRename / onRemove / onBack`. It renders by **device type**: features (`power, mode, clock, schedules, settings`), channels, and widgets (`switch, value, button, number`; `value` supports a `path` into the merged state JSON, `map`, `unit`, `decimals`). Types come from the server registry (offline fallback built in). Topic: `idpass` types use `ID-PASS` (legacy), everything else uses `ID`.
- UX conventions the user demanded: messages **under the field** (green check / red cross), no toasts; every section has a **`?` help dialog** (no explanatory paragraphs on the page); one schedule card open at a time (accordion); conflict rule (inclusive overlap, touching counts, circular week); new schedules start enabled in a free window; 24-hour strip; Persian digits; teal/navy brand with the `o` of the logo as a ring; weekday chips teal when selected; the header must fit a 360 px phone.
- **Local page:** `build.py` inlines `style.css` + `control.js` with `BOME_LOCAL=1` into one gzip'd file -> `bome-esp32/webpage.h` (served by the device in hotspot mode). Therefore **any change to control.js or style.css requires re-running build.py and re-flashing the firmware** if the local page must change.
- `build.py` also minifies to `bome-server/public/` and `bome-server/admin/` and rebuilds `bome-super-app.zip`. **Minifier caveat:** it drops lines that start with `//`, strips trailing comments after 2+ spaces, and collapses repeated spaces per line (this affects template literals). Always re-run the tests against the minified output.

## 7. Server and security
- Endpoints: public `/api/config, /types, /news, /products`; auth `/api/auth/{signup,login,google,refresh,logout}`, `/api/me`, `/api/devices` (+ `/probe`), `/api/sync`, `/api/groups`, `/api/orders`, `/api/tickets`, `/api/badges`, `/api/broker`; admin `/api/admin/{stats,users,news,products,orders,tickets,types,settings,provision,audit}`; hooks `/api/mqtt/{auth,acl}`; WebSocket tunnel `wss://<domain>/mqtt`.
- Implemented: scrypt password hashes, 15-minute access JWT + rotating 30-day refresh token, session revocation through a token version, lockout (5 failures -> 15 minutes) and rate limits (signup 5/h via `SIGNUP_LIMIT`, login, orders, tickets, probe; global 300/min except hooks), device records AES-256-GCM (AAD = user:device), strict CSP (no inline scripts), CORS allowlist, 64 KB body limit, input validation, admin audit log, `textContent` rendering, broker credentials never in public JS.
- **EMQX 5.x per-user access:** users connect as `u<id>` with a 12-hour broker JWT as password. `/api/mqtt/acl` lets a user read tele/stat and publish cmnd only for topics of devices in their own account (no wildcards in the device segment; users cannot publish status). `probe` grants 2 minutes of test permission before a device is saved. Hooks are protected by the header `x-bome-key` (`MQTT_HOOK_KEY`). Responses follow EMQX 5 JSON `{result: allow|deny|ignore}`. This was verified **only against a simulator, never against a real EMQX**.
- **Device codes (`DEVICE_MASTER_KEY`):** per device, three secrets are *derived* by HMAC and never stored: the claim code (printed on the label/QR; proves ownership; the first account to claim owns the device), the MQTT password, and the hotspot password. Devices authenticate through the same hook (username = device id); a wrong password returns `ignore` (falls through to a built-in DB authenticator during migration). Without the key the server runs in legacy mode (password-in-topic types still work).
- Devices per account: unlimited (`MAX_DEVICES=0`); groups limit 20.
- Env vars: `PORT (3000), DATA_DIR (/data, persistent disk), TRUST_PROXY=1, ADMIN_EMAIL / ADMIN_PASSWORD (first run only), JWT_SECRET, VAULT_KEY, DEVICE_MASTER_KEY, MQTT_HOOK_KEY, BROKER_URL (wss://boome.ir/mqtt), BROKER_WS_TARGET (ws://<EMQX external host>:<port>/mqtt), ALLOWED_ORIGINS, GOOGLE_CLIENT_ID, MAX_DEVICES, SIGNUP_LIMIT`. Losing or changing `VAULT_KEY` or `DEVICE_MASTER_KEY` invalidates stored data and device codes.
- Database: a SQLite file on a Runflare disk. The user has Runflare DB services but never chose a type. Porting to PostgreSQL would need a driver (it breaks the zero-dependency design); do it only if scale demands.

## 8. Testing done (and its limits)
- `node --no-warnings bome-server/test.js` -> **126 passed**.
- `bome-tests/ctl_test.js` (control module with fake DOM + fake MQTT: 8 device types, multi-channel, widgets, verify flow, token refresh) -> 21 passed. `bome-tests/e2e.js` (real server + shell + all 9 admin tabs against a fake DOM) -> 40 passed. Both were also run against the **minified** build. Paths inside them refer to the sandbox layout; adjust if needed.
- The firmware's timer/J02 engine was simulated in C++ with a fake clock (all phases passed; that file was not kept). The firmware was syntax-checked earlier with hand-written Arduino mocks (mocks lost). The **latest firmware edit (device_config.h and id-only topics) was only checked for brace/paren balance, not compiled**.
- **Never verified:** real browser rendering on the J6 or an iPhone, camera QR scan, Google sign-in, a real EMQX (hooks, WebSocket), Runflare WebSocket pass-through, secure boot / flash encryption, the new firmware on a board.

## 9. Security gaps and decisions
1. **ESP8266 has no flash encryption or secure boot**: anyone with serial access can dump the firmware and its secrets. If firmware confidentiality matters, the product must use **ESP32 (preferably C3/S3, or ESP32 rev3+)** with Flash Encryption (Release mode), Secure Boot v2, UART download and JTAG disabled through eFuse, NVS encryption, and no Serial prints. This is irreversible, needs ESP-IDF or PlatformIO (not the Arduino IDE), and must be tried on sacrificial boards first. Per-device derived secrets limit the damage from one broken unit.
2. Not built: admin 2FA (TOTP), e-mail password reset (the admin resets passwords manually today), a payment gateway (only purchase *requests* exist), push notifications.
3. A legacy shared broker account (`dfg` on Mosquitto) still exists for the old test devices; remove it after migration.
4. The refresh token lives in `localStorage` (mitigated by CSP and no inline scripts); the admin panel uses `sessionStorage`.

## 10. Errors met and lessons (do not repeat)
- **Tasmota:** standard builds lack `IF/THEN/ENDIF` in rules; `%mem%` substitution inside `Publish` topics is unreliable; relay-less devices publish a bare `POWER` (not `POWER1`); v15 timers use `Enable` (not `Arm`); two devices with the same MQTT Client ID kick each other off the broker; a partial RESULT (for example only `POWER2`) must not shrink the known channel count; the phone's auto-translate misled debugging.
- **App:** late device replies overwrote in-progress edits (race), fixed with `dirty` / `saving` guards and save verification by re-reading timers. A retained LWT `Online` stays after power loss, so the app uses a heartbeat every 8 s and marks offline after 20 s without a reply. The schedule list showed foreign Tasmota timers (Output 2-4): now only valid pairs are shown, extras are warned about and cleared on save. HTTPS pages cannot call `http://192.168.4.1` or `ws://` (mixed content), so the device serves its own page. First launch must not mark all products as "new".
- **Firmware:** the PubSubClient API issue (section 4). **Starting a Wi-Fi scan right when the AP starts made phones fail to join.** AP+STA together is unstable, and the AP channel jumps to the router's during STA tests (a phone may drop briefly). A phone's **saved network with the same SSID** (from the old Tasmota hotspot) blocks joining: tell the user to "Forget" it. Upload failures on boards without auto-reset: hold BOOT.
- **Server/tests:** the signup rate limit tripped the test suite (now configurable via `SIGNUP_LIMIT`); an oversized body must answer 413 and then close; Node needs >=22.13 for unflagged `node:sqlite`.
- **Infra:** EMQX on Runflare **cannot get a custom domain or SSL** (only the Docker service can), hence the WebSocket tunnel through the Docker service. Runflare Docker offers Expose Port 3000/80/8000/5000 (**3000** chosen).

## 11. Latest changes (newest first)
1. WebSocket tunnel `/mqtt` -> `BROKER_WS_TARGET` (fixed target, origin check, 20 connections per IP); `/api/broker` derives `wss://<host>/mqtt` if `BROKER_URL` is empty. 126 tests.
2. Device-code mode, id-only topics, device broker authentication through the hook, `/api/admin/provision` + admin "Label/QR" tab (CSV, QR, `device_config.h`), unlimited devices, Docker port 3000. The firmware now needs `device_config.h`.
3. EMQX per-user hooks, per-user broker token, probe, exclusive claim of id-only devices.
4. Super app: shell/control split, admin panel, registry, QR, store, tickets, server with tests.
5. Earlier: hotspot UX fixes, ToWifi preflight, TimeSync errors, AutoBack, J02 replaced by two schedule kinds, accordion cards, help dialogs, field-level messages, J6 header fix.

## 12. Current status and pending items
- The user was configuring **Runflare**: a Docker service (port 3000, disk at `/data`), a Secret `bome-secrets` plus env vars on the **Docker** service (none are needed on EMQX), domain `boome.ir` bound to Docker, **EMQX 5.8.2** (5.7.2 also offered).
- Still to do by the user: put EMQX's external WebSocket address into `BROKER_WS_TARGET`; configure EMQX Authentication and Authorization (HTTP Server -> `https://boome.ir/api/mqtt/auth` and `/acl`, header `x-bome-key`, body templates are in the README) plus a Built-in DB authenticator and `no_match=deny`; point devices to the EMQX TCP port mapped to 1883; test with EMQX's WebSocket client as `u<id>`.
- Unsure: whether Runflare's proxy forwards WebSocket upgrades to the Docker service (the panel has a "Socket.io" setting; try enabling it).
- The test device `BM-TEST01` must be re-provisioned (new `device_config.h`) and re-flashed; old firmware/app topics are incompatible.
- **Unanswered question to the user:** build an NVS-based provisioning image so mass production needs no per-device compile?
- Ideas offered but not chosen: Bale/Telegram bot for alerts and commands, vacation mode.

### EMQX gotchas (found while helping with the Runflare setup)
- Runflare's panel for the EMQX ready app has only: terminal, usage chart, logs, access logs, environment variables, backups, **Networks** (ClusterIP/NodePort), **Config Map**, health test, settings. **There is no authentication/authorization screen there**: those are inside EMQX's own web dashboard (port 18083, default login `admin` / `public`, change it immediately), so a NodePort for 18083 must be added temporarily (and removed afterwards). Also needed: NodePorts for 1883 (devices, already present as service `emqxbome`) and 8083 (WebSocket for the server tunnel).
- EMQX's default **file authorizer ends with `{allow, all}`** (confirmed in EMQX docs), so devices that get `ignore` from the HTTP hook would be allowed everything. After adding the HTTP authorizer: move it **above** the file source, edit the file rules to `{allow, {username, "dfg"}, all, ["#"]}.` (legacy, optional) + `{deny, all}.`, and set **No Match = deny**.
- Dashboard changes live in EMQX's data directory: if the Runflare service has no persistent volume they may be lost on restart. EMQX also accepts env-var configuration (`EMQX_AUTHENTICATION__1__MECHANISM=password_based`, `...__BACKEND=http`, `...__URL`, `...__BODY`, `...__HEADERS`); the authorization file-source override via env is unverified.
- A Docker service and EMQX in the same Runflare project may be able to talk over a ClusterIP network (internal DNS name unverified), which would avoid exposing the WebSocket port.

## 13. Rules so the project does not break
1. Keep the **command/JSON protocol** (section 5) and the **shell<->control contract** (section 6) stable. New device behaviour belongs in a registry type or in `control.js` only.
2. After editing `control.js`, `style.css`, `app.js` or the admin files: run `python3 bome-app/build.py`, then `node --no-warnings bome-server/test.js`, `bome-tests/ctl_test.js` and `bome-tests/e2e.js` (also against the minified files).
3. Do not change the `Tm` struct, NVS key names or the slot pairing without a migration note; do not reuse timer slots for other purposes.
4. Never embed secrets in public files or topics; keep the HMAC derivation labels (`claim`, `mqtt`, `ap`) unchanged or every device breaks.
5. Do not run hotspot and Wi-Fi together; do not scan during AP start.
6. `types.default.json` seeds only an empty DB; edit types through the admin panel afterwards.
7. Say clearly what you could not test.

## 14. Resources used
- Tasmota commands, rules and timers documentation and community threads (Timer JSON, `SwitchMode`, `WifiConfig`, `Backlog`, `Rule` / `RuleTimer`).
- XY-J02 / XY-LJ02 delay-relay module product pages (modes P1.x, P2, P3.x, P4 and OP/CL/LOP parameters): https://aws.robu.in/product/xy-lj02-6-30v-micro-usb-digital-lcd-display-time-module and https://othoba.com/relay-module-xy-j02-time-delay-power-cut-off-trigger-delay-cycle-timing-circuit-switch-blue-electrox-bd-836459
- EMQX 5 HTTP authentication/authorization (JSON `result`, placeholders `${username} ${password} ${topic} ${action}`), written from knowledge and still to be checked against the installed version.
- ESP-IDF flash encryption, secure boot v2 and eFuse documentation (not applied yet).
- Runflare portal (project 35634); sites `dome1.ir` (old static app) and `boome.ir` (new domain, bound to Docker only).
