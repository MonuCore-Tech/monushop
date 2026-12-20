// Source-only app test: no publication, no real profile, no external font service.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { launch, assert, tmp, near } from './helpers.mjs';

async function withDesktop(name, run) {
  const app = await launch();
  try { return await run(app); }
  catch (err) { try { await app.shot(name+'-error'); } catch (_) {} throw err; }
  finally {
    // This isolated test profile must close cleanly, even if an assertion fails with unsaved test data.
    try { await app.eval(() => { window.MS.dirty=false; }); } catch (_) {}
    await app.ea.close();
  }
}

test('MonuFont Studio import button, live lettering, save, portable reopen on a clean profile', async () => {
  const root = tmp('mnfnt');
  const input = path.join(root, 'Studio-sample.mnfnt');
  const job = path.join(root, 'MonuFont-test.mdft');
  fs.writeFileSync(input, JSON.stringify({
    format:'monufont', version:1, family:'MonuFont Prototype', unitsPerEm:1000, capHeight:1000, baseline:0,
    glyphs:{A:{advance:1000, contours:[[[100,0],[420,1000],[580,1000],[900,0],[720,0],[645,250],[355,250],[280,0]],[[408,390],[592,390],[500,705]]]}},
    provenance:'Original prototype geometry', readiness:'draft'
  }));
  let font, outline;
  try {
    await withDesktop('monufont-import', async app => {
      await app.nextFile(input);
      await app.w.locator('#pb-importfont').click();
      await app.w.waitForFunction(() => [...document.querySelectorAll('#pb-font option')].some(o => o.value.startsWith('MonuFont draft: ')));
      const dialogs = await app.fileDialogs();
      assert.deepEqual(dialogs.at(-1).opts.filters[0].extensions, ['mnfnt']);
      font = await app.eval(() => window.MS.core.fonts.listFonts().find(f => f.startsWith('MonuFont draft: ')));
      assert.equal(fs.readdirSync(path.join(app.userData,'monufonts')).length,1);
      await app.w.selectOption('#pb-font', font);
      await app.w.fill('#pb-cap','2');
      await app.w.press('#pb-cap','Enter');
      const id = await app.addText('A A',0,0);
      assert.ok(id);
      const result = await app.eval(id => {
        const m=window.MS, t=m.doc.get(id);
        return {font:t.font, text:t.text, cap:m.core.text.measureCap(t), path:m.core.text.outline(t),
          drawn:!!document.querySelector('#world [data-id="'+id+'"]')};
      }, id);
      assert.equal(result.font,font); assert.equal(result.text,'A A'); near(result.cap,2,0.001);
      assert.ok(result.drawn); outline=result.path; assert.ok(outline.length);
      await app.eval(async file => { const m=window.MS; m.saveDialog=async()=>file; await m.files.saveJob(true); },job);
      const d=JSON.parse(fs.readFileSync(job,'utf8')); assert.equal(d.version,2); assert.ok(d.monuFonts[font]);
      await app.shot('monufont-draft-saved');
    });
    fs.unlinkSync(input);
    await withDesktop('monufont-reopen', async app => {
      assert.equal(await app.eval(font=>window.MS.core.fonts.listFonts().includes(font),font),false);
      const reopened=await app.eval(async file => {
        const m=window.MS; await m.files.openJob(file);
        const t=m.doc.objects.find(o=>o.type==='text'&&o.text==='A A');
        return {font:t.font,path:m.core.text.outline(t),available:[...document.querySelectorAll('#pb-font option')].some(o=>o.value===t.font),
          drawn:!!document.querySelector('#world [data-id="'+t.id+'"]')};
      },job);
      assert.equal(reopened.font,font); assert.equal(reopened.available,true); assert.equal(reopened.drawn,true);
      assert.deepEqual(reopened.path,outline);
      await app.shot('monufont-draft-reopened');
    });
  } finally {fs.rmSync(root,{recursive:true,force:true});}
});
