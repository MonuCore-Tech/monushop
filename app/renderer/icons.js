'use strict';
// Toolbar icons: small 24 x 24 line drawings, drawn here so they ship with the app (no icon files,
// no outside icon set). Keyed by the button's short label. Stroke = currentColor.
(function () {
  const S = (inner, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra}>${inner}</svg>`;
  // a little stone (serp top die on a base) used by several monument tools
  const stone = '<path d="M5 8 C8 6 10 5 12 5 C14 5 16 6 19 8 V18 H5 Z"/><path d="M3 18 H21 V21 H3 Z"/>';
  const sw = (gray, extra = '') => S(`<rect x="4" y="4" width="16" height="16" rx="2" fill="${gray}" stroke="#333"/>${extra}`);

  const ICONS = {
    // draw
    Pick: S('<path d="M6 3 L6 19 L10 15 L13 21 L15.5 20 L12.5 14 L18 14 Z" fill="currentColor" fill-opacity="0.12"/>'),
    Node: S('<path d="M4 18 C7 6 17 18 20 6"/><rect x="2.5" y="16.5" width="3" height="3" fill="#fff"/><rect x="18.5" y="4.5" width="3" height="3" fill="#fff"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M8 8 L16 16" stroke-dasharray="2 2" stroke-width="1"/>'),
    Rect: S('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
    Ellip: S('<ellipse cx="12" cy="12" rx="8.5" ry="6"/>'),
    Line: S('<path d="M4 20 L20 4"/><circle cx="4" cy="20" r="1.5" fill="currentColor"/><circle cx="20" cy="4" r="1.5" fill="currentColor"/>'),
    Text: S('<path d="M5 6 V4 H19 V6"/><path d="M12 4 V20"/><path d="M9 20 H15"/>'),
    // design
    ST: S(stone),
    CB: S('<path d="M5 9 V20 H19 V9 L16 6 H8 Z"/><path d="M5 9 L8 6 L8 10 Z" fill="currentColor"/><path d="M19 9 L16 6 L16 10 Z" fill="currentColor" fill-opacity="0.35"/>'),
    FC: S('<path d="M5 8 C8 6 10 5 12 5 C14 5 16 6 19 8 V20 H5 Z"/><path d="M7 7.2 C9 6 10.5 5.6 12 5.6 C13.5 5.6 15 6 17 7.2 V11 H7 Z" fill="currentColor" fill-opacity="0.3"/>'),
    PN: S('<rect x="3" y="6" width="18" height="12" rx="2.5"/><rect x="5" y="8" width="14" height="8" rx="1.5" stroke-width="1"/><path d="M8 11 H16 M9 13.5 H15" stroke-width="1.3"/>'),
    LT: S('<path d="M5 19 L10 5 L15 19 M7 14 H13"/><path d="M19 5 V19 M17.5 6.5 L19 5 L20.5 6.5 M17.5 17.5 L19 19 L20.5 17.5" stroke-width="1.2"/>'),
    RL: S('<rect x="3" y="5" width="18" height="14" rx="1" fill="currentColor" fill-opacity="0.25"/><path d="M8 16 L12 8 L16 16 M9.6 13 H14.4" stroke-width="2.4" stroke="#fff"/><path d="M8 16 L12 8 L16 16 M9.6 13 H14.4" stroke-width="1.2"/>'),
    AL: S('<circle cx="12" cy="9" r="2.2"/><path d="M12 6.8 C11 4 13 3 12 6.8 M9.8 9 C7 8 7 10.5 9.8 9 M14.2 9 C17 8 17 10.5 14.2 9 M10.5 10.8 C9 13 11 13.5 11.2 11.2 M13.5 10.8 C15 13 13 13.5 12.8 11.2"/><path d="M12 11.5 V20 M12 16 C14 14 16 14.5 17 15 C15.5 16.5 14 16.8 12 16"/>'),
    VS: S('<path d="M8 4 H16 M9 4 C9 7 7 9 7.5 13 C8 17 9 18 9 20 H15 C15 18 16 17 16.5 13 C17 9 15 7 15 4"/><path d="M7 21 H17"/>'),
    PH: S('<ellipse cx="12" cy="12" rx="7" ry="9"/><ellipse cx="12" cy="12" rx="5.2" ry="7.2" stroke-width="1"/><circle cx="12" cy="10" r="2"/><path d="M8.5 17 C9 14 15 14 15.5 17"/>'),
    MC: S('<path d="M12 3 V21" stroke-dasharray="2 2"/><path d="M4 7 H9 V17 H4 Z" fill="currentColor" fill-opacity="0.25"/><path d="M20 7 H15 V17 H20 Z"/>'),
    FL: S('<path d="M5 9 H18 M15 6 L18 9 L15 12"/><path d="M19 15 H6 M9 12 L6 15 L9 18"/>'),
    SE: S('<path d="M3 4 V20 M21 4 V20"/><rect x="7" y="8" width="3" height="8" fill="currentColor" fill-opacity="0.3"/><rect x="14" y="8" width="3" height="8" fill="currentColor" fill-opacity="0.3"/><path d="M4 12 H6.5 M10.5 12 H13.5 M17.5 12 H20" stroke-width="1"/>'),
    // finishes (true finish-map grays, with a hint of the texture)
    Blk: sw('#000000'),
    Wht: sw('#ffffff'),
    Fro: sw('#e5e5e5', '<path d="M7 8 h1 M11 7 h1 M15 9 h1 M8 13 h1 M13 12 h1 M16 15 h1 M10 16 h1" stroke="#999" stroke-width="1.4"/>'),
    RP: sw('#cccccc', '<path d="M4 9 L7 7.5 L9 9.5 L12 7 L14 9 L17 7.5 L20 9" stroke="#555" stroke-width="1.2"/>'),
    Pol: sw('#b2b2b2', '<path d="M7 17 L17 7 M10 18 L18 10" stroke="#fff" stroke-width="1.2" stroke-opacity="0.8"/>'),
    RR: sw('#999999', '<path d="M7 8 l1 1 M12 7 l-1 1 M16 10 l1 -1 M8 14 l1 -1 M13 13 l1 1 M16 16 l-1 1 M10 17 l1 1" stroke="#444" stroke-width="1.4"/>'),
    SBu: sw('#7f7f7f', '<path d="M12 12 L12 6 M12 12 L17 9 M12 12 L17 15 M12 12 L12 18 M12 12 L7 15 M12 12 L7 9" stroke="#ddd" stroke-width="1.1"/>'),
    AF: S('<rect x="4" y="4" width="16" height="16" rx="2" fill="#000" stroke="#333"/><path d="M8 8 C10 6 14 6 16 8 C18 10 18 14 16 16 C14 18 10 18 8 16 C6 14 6 10 8 8 Z" fill="#e5e5e5" stroke="none"/>'),
    SP: S('<rect x="4" y="4" width="16" height="16" rx="2" fill="#e5e5e5" stroke="#333"/><circle cx="12" cy="12" r="4" fill="#b2b2b2" stroke="#333"/><path d="M16 16 L20.5 20.5" stroke-width="2"/>'),
    TK: S('<path d="M8 5 H13 C16 5 16 11 13 11 H8 Z M8 11 H14 C17.5 11 17.5 19 14 19 H8 Z" stroke-width="2.6"/>'),
    HB: S('<rect x="4" y="4" width="16" height="16" rx="1" stroke-width="3"/><rect x="7.5" y="7.5" width="9" height="9" fill="#e5e5e5" stroke="none"/>'),
    SL: S('<path d="M3 15 L15 3 L21 9 L9 21 Z"/><path d="M6 12 l2 2 M9 9 l2 2 M12 6 l2 2 M7.5 10.5 l1 1 M10.5 7.5 l1 1" stroke-width="1.1"/>'),
    ML: S('<path d="M4 12 H20" stroke-width="3.5"/><path d="M4 6 V9 M4 15 V18 M20 6 V9 M20 15 V18" stroke-width="1"/><path d="M12 4 V7.5 M10.5 6 L12 7.5 L13.5 6 M12 20 V16.5 M10.5 18 L12 16.5 L13.5 18" stroke-width="1"/>'),
    OS: S('<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8 16.5 L16 5 M16 16.5 L8 5"/>'),
    HL: S('<path d="M4 6 H20" stroke-width="0.8"/><path d="M4 12 H20" stroke-width="2"/><path d="M4 18 H20" stroke-width="3.5"/>'),
    // shapes
    Weld: S('<path d="M9.5 6.5 A6 6 0 1 0 12 17.6 A6 6 0 1 0 14.5 6.5 A6 6 0 0 0 9.5 6.5 Z" fill="currentColor" fill-opacity="0.2"/>'),
    Trim: S('<circle cx="10" cy="12" r="7" fill="currentColor" fill-opacity="0.2"/><circle cx="17" cy="12" r="5" fill="#fff" stroke-dasharray="2 2"/>'),
    Inter: S('<circle cx="9" cy="12" r="6" stroke-width="1" stroke-dasharray="2 2"/><circle cx="15" cy="12" r="6" stroke-width="1" stroke-dasharray="2 2"/><path d="M12 6.8 A6 6 0 0 1 12 17.2 A6 6 0 0 1 12 6.8 Z" fill="currentColor" fill-opacity="0.45"/>'),
    Comb: S('<rect x="4" y="4" width="16" height="16" rx="1" fill="currentColor" fill-opacity="0.25"/><circle cx="12" cy="12" r="4" fill="#fff"/>'),
    Offs: S('<rect x="8" y="8" width="8" height="8" rx="1"/><rect x="4" y="4" width="16" height="16" rx="4" stroke-dasharray="2.5 2"/>'),
    Curv: S('<path d="M4 6 V4 H12 V6 M8 4 V14" stroke-width="1.3"/><path d="M12 20 C14 12 18 18 20 10"/><rect x="10.8" y="18.8" width="2.4" height="2.4" fill="#fff"/><rect x="18.8" y="8.8" width="2.4" height="2.4" fill="#fff"/>'),
    // cut prep
    CT: S('<path d="M6 3 H15 L19 7 V21 H6 Z"/><path d="M15 3 V7 H19"/><path d="M9 11 C10.5 10 12 9.6 13 10 C14 10.3 15 10.8 16 11.5 V18 H9 Z" stroke-width="1.1"/>'),
    CC: S('<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8 8 L9.5 9.5 L12 7 M8 13 L9.5 14.5 L12 12" stroke-width="1.3"/><path d="M14 8.5 H16.5 M14 13.5 H16.5 M8 18 H16.5" stroke-width="1.1"/>'),
    OE: S('<path d="M5 17 C4 8 13 3 18 9 C20 12 18 17 13 17"/><circle cx="5" cy="17" r="2" fill="#e00000" stroke="#e00000"/><circle cx="13" cy="17" r="2" fill="#e00000" stroke="#e00000"/>'),
    DB: S('<rect x="7" y="7" width="12" height="12" rx="1"/><rect x="4" y="4" width="12" height="12" rx="1" stroke-dasharray="2 2"/><path d="M10 13 H16" stroke-width="2"/>'),
    SK: S('<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 L20 20" stroke-width="2.2"/><circle cx="8" cy="9" r="0.8" fill="currentColor"/><circle cx="11.5" cy="8" r="0.6" fill="currentColor"/><circle cx="10.5" cy="12" r="0.7" fill="currentColor"/>'),
    JL: S('<path d="M10 14 L14 10"/><path d="M8.5 11.5 L6.5 13.5 A3 3 0 0 0 10.5 17.5 L12.5 15.5"/><path d="M15.5 12.5 L17.5 10.5 A3 3 0 0 0 13.5 6.5 L11.5 8.5"/>'),
    CF: S('<path d="M6 3 H15 L19 7 V21 H6 Z"/><path d="M15 3 V7 H19"/><path d="M9 17 L9 12 C9 10 12 10 12 12 C12 14 15 14 15 12 L15 10" stroke-width="1.3" stroke-dasharray="2.2 1.4"/>'),
    Send: S('<rect x="2.5" y="12" width="19" height="6" rx="1.5"/><path d="M5 18 V20 M19 18 V20"/><path d="M7 15 H17" stroke-width="1"/><path d="M12 3 V9.5 M9.5 7 L12 9.5 L14.5 7"/>'),
  };
  window.MS.icons = ICONS;
})();
