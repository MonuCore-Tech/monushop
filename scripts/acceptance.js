#!/usr/bin/env node
'use strict';
// Runs the whole acceptance suite (test/acceptance) and prints PASS / FAIL / BLOCKED with a score line.
// BLOCKED = needs something this machine doesn't have (MonuClip/MixFont assets, the shop PC, the cutter).
// Set MONUSHOP_SKIP_INSTALLER=1 to skip the Windows installer build; MONUSHOP_ASSETS=<folder> to point at the assets.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'test', 'acceptance');
const only = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js') && (!only.length || only.some((o) => f.includes(o)))).sort().map((f) => path.join('test', 'acceptance', f));
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=4', `--test-reporter=${path.join(__dirname, 'score-reporter.mjs')}`, '--test-reporter-destination=stdout', ...files], { cwd: root, stdio: 'inherit' });
process.exit(r.status == null ? 1 : r.status);
