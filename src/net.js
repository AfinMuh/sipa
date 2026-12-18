'use strict';
const os = require('node:os');
const { getSetting } = require('./db');

// Port dari SIPA_PORT/SIPA_PUBLIC_PORT > data\config.json > bawaan 7420/7421 (lihat config.js)
const { resolvePorts } = require('./config');
const { staff: PORT_STAFF, public: PORT_PUBLIC } = resolvePorts();

function rank(ip) {
  if (ip.startsWith('192.168.')) return 0;
  if (ip.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

// Alamat IPv4 di jaringan lokal (tanpa loopback & alamat otomatis 169.254)
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      if (/vethernet|virtualbox|vmware|docker|wsl|hyper-v/i.test(name)) continue;
      out.push({ name, address: a.address });
    }
  }
  return out.sort((x, y) => rank(x.address) - rank(y.address));
}

function serverHost() {
  return getSetting('server_host', '') || (lanAddresses()[0] || {}).address || 'localhost';
}

const staffUrl = (host = serverHost()) => `http://${host}:${PORT_STAFF}`;
const publicUrl = (host = serverHost()) => `http://${host}:${PORT_PUBLIC}`;

module.exports = { PORT_STAFF, PORT_PUBLIC, lanAddresses, serverHost, staffUrl, publicUrl, hostname: os.hostname };
