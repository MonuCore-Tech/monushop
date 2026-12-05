'use strict';
// Send to Cutter over USB, serial or network.
//  usb     - Windows: the cutter shared as a printer (\\localhost\ShareName) or a raw device path; the
//            bytes are copied to it like "copy /b job.plt \\localhost\Share".
//  serial  - COM port (Windows \\.\COM3) or /dev/tty.* : the port is set up (mode / stty), then written.
//  network - raw TCP (port 9100), the way network sign cutters take HP-GL.
//  file    - just write the .plt (any other route, or for testing).
const fs = require('fs');
const net = require('net');
const { execFileSync } = require('child_process');

function writeToPath(target, data) {
  return new Promise((resolve, reject) => {
    fs.open(target, 'w', (err, fd) => {
      if (err) return reject(new Error(`Couldn't open ${target}: ${err.message}`));
      fs.write(fd, data, (e2) => {
        fs.close(fd, () => (e2 ? reject(e2) : resolve({ bytes: Buffer.byteLength(data), target })));
      });
    });
  });
}

function configureSerial(port) {
  const baud = port.baud || 9600;
  if (process.platform === 'win32') {
    const com = String(port.target).replace(/^\\\\\.\\/, '');
    execFileSync('mode', [com, `BAUD=${baud}`, 'PARITY=n', 'DATA=8', 'STOP=1', port.xon === false ? 'xon=off' : 'xon=on'], { windowsHide: true });
  } else {
    execFileSync('stty', ['-f', port.target, String(baud), 'cs8', '-cstopb', '-parenb']);
  }
}

function sendNetwork(port, data, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: port.host, port: port.port || 9100 });
    const t = setTimeout(() => { sock.destroy(); reject(new Error(`No answer from ${port.host}:${port.port || 9100}`)); }, timeoutMs);
    sock.on('error', (e) => { clearTimeout(t); reject(e); });
    sock.on('connect', () => {
      sock.end(data, () => { clearTimeout(t); resolve({ bytes: Buffer.byteLength(data), target: `${port.host}:${port.port || 9100}` }); });
    });
  });
}

async function sendToCutter(data, port) {
  if (!port || !port.kind) throw new Error('No cutter port set - pick one in the cutter profile.');
  switch (port.kind) {
    case 'network': return sendNetwork(port, data, port.timeoutMs);
    case 'serial': configureSerial(port); return writeToPath(port.target, data);
    case 'usb':
    case 'file':
      if (!port.target) throw new Error('No port or share name set for this cutter.');
      return writeToPath(port.target, data);
    default: throw new Error(`Unknown port kind "${port.kind}"`);
  }
}

module.exports = { sendToCutter, sendNetwork, writeToPath };
