'use strict';
// Cutter profiles. USB roll cutter first, then generic HPGL for any sign-shop plotter.
// Shops edit these in Settings; their own copies are saved on their machine, never in this repo.
//
// GUESSES (confirm with a test cut on the shop's cutter): 1016 steps per inch (HP-GL standard),
// origin at the job's lower-left, no rotation, 0.02 in overcut, connected over USB as a Windows printer
// share. Speed (VS) and force (FS) are left to the cutter's front panel unless set here.
const PROFILES = [
  {
    id: 'usb-roll-cutter', name: 'USB roll cutter (HPGL, 1016 steps/in)',
    stepsPerInch: 1016, overcut: 0.02, init: 'IN;', speed: null, force: null, rotate: false, mirror: false,
    trailer: 'PU0,0;SP0;', originMargin: 0,
    port: { kind: 'usb', target: '\\\\localhost\\Cutter', baud: 9600 },
    notes: 'HP-GL. Share the cutter as a Windows printer (Generic / Text Only driver) and put its share name in Port, or pick its COM port. Test cut first: scale, orientation, overcut, cut order.',
  },
  {
    id: 'generic-hpgl', name: 'Generic HPGL (1016 steps/in)',
    stepsPerInch: 1016, overcut: 0.02, init: 'IN;', speed: null, force: null, rotate: false, mirror: false,
    trailer: 'PU0,0;SP0;', originMargin: 0, port: { kind: 'file', target: '' },
    notes: 'Most sign-shop cutters read this .plt.',
  },
  {
    id: 'generic-hpgl-1000', name: 'Generic HPGL (1000 steps/in)',
    stepsPerInch: 1000, overcut: 0.02, init: 'IN;', speed: null, force: null, rotate: false, mirror: false,
    trailer: 'PU0,0;SP0;', originMargin: 0, port: { kind: 'file', target: '' },
    notes: 'For cutters that count 1000 steps per inch.',
  },
  {
    id: 'generic-hpgl-network', name: 'Network cutter (raw TCP 9100)',
    stepsPerInch: 1016, overcut: 0.02, init: 'IN;', speed: null, force: null, rotate: false, mirror: false,
    trailer: 'PU0,0;SP0;', originMargin: 0, port: { kind: 'network', host: '192.168.1.50', port: 9100 },
    notes: 'Cutters with an Ethernet port that accept raw HP-GL.',
  },
];

function getProfile(id, custom = []) {
  return custom.find((p) => p.id === id) || PROFILES.find((p) => p.id === id) || PROFILES[0];
}
function validateProfile(p) {
  const problems = [];
  if (!(p.stepsPerInch > 0)) problems.push('steps per inch must be more than 0');
  if (p.overcut < 0) problems.push('overcut cannot be negative');
  if (!p.port || !['usb', 'serial', 'network', 'file'].includes(p.port.kind)) problems.push('port kind must be usb, serial, network or file');
  return problems;
}

module.exports = { PROFILES, getProfile, validateProfile };
