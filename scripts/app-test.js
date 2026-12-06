#!/usr/bin/env node
'use strict';
// Runs the app-driven suite (test/app): each test starts the real MonuShop window with Playwright, clicks the
// toolbar and dialog buttons, and checks the job and a screenshot. Prints PASS / FAIL / BLOCKED and a score line.
// npm run app-test [-- name-filter ...]
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'test', 'app');
const only = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && (!only.length || only.some((o) => f.includes(o)))).sort().map((f) => path.join('test', 'app', f));
const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.MONUSHOP_APP_CONCURRENCY || 3}`, '--test-timeout=240000', `--test-reporter=${path.join(__dirname, 'score-reporter.mjs')}`, '--test-reporter-destination=stdout', ...files],
  { cwd: root, stdio: 'inherit', env: { ...process.env, MONUSHOP_SUITE: 'app' } });
process.exit(r.status == null ? 1 : r.status);
