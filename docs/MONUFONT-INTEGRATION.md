# Integrated MonuFont Library and Studio — QA candidate

The public MonuFont web assets are the single canonical source. The desktop bundles the 27 exact files pinned to 326b43fb5c392ba2aca0084484c9187f9be09d40 (including all six font OFL notices and archives). No private network access, paid key, account, or browser-at-runtime is needed. The narrow sandboxed Electron bridge exposes only install/list/read of validated native revisions. The desktop core imports the same browser schema.

Local checks on December 21, 2026: all 27 SHA-256 matches and shared schema identity; 47 existing unit tests; actual Chromium browser regression including all six starters, catalog-to-Studio action, mixed and uppercase case modes, kerning, curves, custom character, save/reopen, migration, malformed rejection, mobile layout. Windows and Mac packaged tests remain mandatory, including the integrated editor and native portable .mdft reopen; no production release until they succeed. Native draft fonts are not cut-qualified. Use the existing release and installed updater gates. No new billing/accounts.

Update only via scripts/sync-monufont.cjs from a clean canonical checkout and verify the pinned bundle. Never edit or fork the packaged editor engine independently.
