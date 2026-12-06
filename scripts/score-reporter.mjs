// node:test reporter for the acceptance suite (and the app suite, MONUSHOP_SUITE=app): PASS / FAIL / BLOCKED per
// test and a score line.
import fs from 'node:fs';
import path from 'node:path';

export default async function* reporter(source) {
  const results = [];
  const notes = new Map(); // file -> diagnostics waiting for their test
  for await (const ev of source) {
    const d = ev.data || {};
    if (ev.type === 'test:diagnostic' && d.nesting > 0) {
      const k = d.file || '';
      if (!notes.has(k)) notes.set(k, []);
      notes.get(k).push(d.message);
      continue;
    }
    if ((ev.type === 'test:pass' || ev.type === 'test:fail') && d.nesting === 0 && !(d.details && d.details.type === 'suite')) {
      const k = d.file || '';
      const diag = notes.get(k) || [];
      notes.set(k, []);
      let status = ev.type === 'test:pass' ? 'PASS' : 'FAIL';
      let reason = '';
      if (d.skip !== undefined && d.skip !== false) { status = String(d.skip).startsWith('BLOCKED') ? 'BLOCKED' : 'SKIP'; reason = String(d.skip).replace(/^BLOCKED:\s*/, ''); }
      if (status === 'FAIL') {
        const err = d.details && d.details.error;
        const cause = err && (err.cause || err);
        reason = String((cause && cause.message) || err || 'failed').split('\n')[0];
      }
      const name = d.name || '';
      results.push({ id: name.split(' ')[0], name, status, reason, notes: diag, ms: Math.round((d.details && d.details.duration_ms) || 0) });
      const tag = status.padEnd(7);
      yield `${tag} ${name}${reason ? `\n          ${reason}` : ''}\n`;
      for (const n of diag) yield `          · ${n}\n`;
    }
  }
  const order = (r) => { const m = /^([A-Z]+)-(\d+)([a-z]?)/.exec(r.id); return m ? [m[1], +m[2], m[3]] : [r.id, 0, '']; };
  const groups = ['R', 'SB', 'P', 'L', 'C', 'D', 'F', 'K', 'FL', 'B', 'A', 'G', 'W'];
  const suite = process.env.MONUSHOP_SUITE || 'acceptance';
  results.sort((a, b) => { const [ga, na, sa] = order(a), [gb, nb, sb] = order(b); return (groups.indexOf(ga) - groups.indexOf(gb)) || (na - nb) || sa.localeCompare(sb); });
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const blocked = results.filter((r) => r.status === 'BLOCKED');
  const score = `${pass}/${results.length} ${suite} tests pass (${fail} fail, ${blocked.length} blocked${blocked.length ? ': ' + [...new Set(blocked.map((b) => /MonuClip|MixFont|assets not copied/.test(b.reason) ? 'assets' : /network|reach|online/i.test(b.reason) ? 'network' : /SKIP_INSTALLER/.test(b.reason) ? 'installer skipped' : 'shop PC'))].join(', ') : ''})`;
  yield `\n${'='.repeat(78)}\n${score}\n${'='.repeat(78)}\n`;
  const out = path.join(process.cwd(), 'test-output');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${suite}.json`), JSON.stringify({ score, pass, fail, blocked: blocked.length, total: results.length, results, when: new Date().toISOString() }, null, 1));
}
