'use strict';
// Presentation only. Route actions to the editor or the original toolbar button.
(() => {
  const MS = window.MS;
  const byId = id => document.getElementById(id);
  function watch(node, options, update) {
    new MutationObserver(update).observe(node, options);
    update();
  }
  watch(document.querySelector('title'), { childList:true, subtree:true, characterData:true }, () => {
    byId('job').textContent = document.title.replace(/ - MonuDraft$/, '');
  });
  byId('save-job').onclick = () => MS.cmd('save');
  byId('design').onclick = () => MS.setView('finish');
  byId('preview').onclick = () => MS.setView('granite');
  watch(byId('granite-view'), { attributes:true, attributeFilter:['class'] }, () => {
    const editing = byId('granite-view').classList.contains('hidden');
    byId('design').setAttribute('aria-pressed', editing);
    byId('preview').setAttribute('aria-pressed', !editing);
  });
  for (const button of document.querySelectorAll('[data-command],[data-tool]')) {
    button.onclick = () => {
      button.closest('[popover]')?.hidePopover();
      if (button.dataset.command) MS.cmd(button.dataset.command);
      else document.querySelector('#toolbar [data-label="' + button.dataset.tool + '"]').click();
    };
  }
  const names = {
    Ellip:'Ellipse', ST:'Stone', CB:'Bevel', FC:'Connector', PN:'Panel', LT:'Lettering', RL:'Raised',
    VS:'Vases', PH:'Photo', MC:'Mirror', DP:'Die panel', RV:'Revision', FL:'Flip sides', SE:'Space',
    Blk:'Black', Wht:'White', Fro:'Frost', RP:'Rock pitch', Pol:'Polish', RR:'Rough rock', SBu:'Starburst',
    AF:'Auto finish', SP:'Show polish', TK:'Thicken', HB:'Border', GR:'Grain', SL:'Line size', ML:'Min line',
    LW:'Line width', OS:'Outline', HL:'Hairline', Inter:'Intersect', Comb:'Combine', Offs:'Offset', Curv:'Curves',
    CT:'Cut page', CC:'Cut check', OE:'Open ends', DB:'Doubles', SK:'Specks', JL:'Join lines', CF:'Cut file'
  };
  for (const b of byId('toolbar').querySelectorAll('.tool')) {
    const name = names[b.dataset.label];
    if (name) b.lastElementChild.textContent = name;
  }
  const dock = byId('dockers'), layers = byId('layer-group');
  function inspector(showLayers) {
    layers.hidden = !showLayers;
    dock.hidden = showLayers;
    byId('properties').setAttribute('aria-pressed', !showLayers);
    byId('show-layers').setAttribute('aria-pressed', showLayers);
    byId('side').scrollTop = 0;
  }
  byId('properties').onclick = () => inspector(false);
  byId('show-layers').onclick = () => inspector(true);
  watch(dock, { childList:true }, () => {
    inspector(!dock.childElementCount);
    if (dock.lastElementChild) {
      const box = dock.lastElementChild;
      // Keep title dragging available and allow a floating inspector to dock again.
      const title = box.querySelector('.title');
      title.title = 'Drag to float · Double-click to dock';
      title.ondblclick = () => {
        for (const key of ['position','margin','left','top','right']) box.style[key] = '';
      };
      box.scrollIntoView({block:'nearest'});
    }
  });
  for (const id of ['pb-zoomout','pb-zoomin','pb-fit']) byId('statusbar').append(byId(id));
})();