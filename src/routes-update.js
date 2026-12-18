'use strict';
// Halaman Update aplikasi (admin, hanya dari komputer server). Domain di src/update.js.
const db = require('./db');
const U = require('./update');
const backup = require('./backup');
const { HttpError } = require('./http');
const { esc, fmtDate, VERSION } = require('./util');

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

function register(app, { page, need, isLocal, log }) {
  const guard = (c) => {
    need(c, 'admin');
    if (!isLocal(c.ip)) throw new HttpError(403, 'Update hanya bisa dilakukan dari komputer server.');
  };

  app.get('/update', (c) => {
    guard(c);
    const s = U.state;
    const i = s.info;
    let body = `<div class="card"><h2>Versi terpasang: ${esc(VERSION)}</h2>
<p class="small muted">Komputer server perlu internet saat cek & unduh. Data tidak ikut diubah; backup dibuat otomatis sebelum update dipasang.</p>
<form method="post" action="/update/check"><button class="btn pri" type="submit"${s.status === 'downloading' ? ' disabled' : ''}>Cek update</button></form></div>
<div class="card"><h2>Update otomatis: ${U.autoEnabled() ? '<span class="badge b-tercatat">Aktif</span>' : '<span class="badge b-ditolak">Nonaktif</span>'}</h2>
<p class="small muted">${U.state.auto
    ? 'SIPA memeriksa versi baru sendiri (3 menit setelah menyala, lalu tiap 6 jam), mengunduh versi baru di latar, lalu memasangnya diam-diam saat SIPA tidak dipakai petugas selama 10 menit. Server berhenti ± 1 menit lalu menyala lagi sendiri; data tidak berubah dan backup dibuat dulu.'
    : 'Update otomatis hanya berjalan pada SIPA.exe yang terpasang di komputer server (bukan mode portable / kode sumber).'}
${s.lastCheck ? `<br>Terakhir diperiksa: ${esc(fmtDate(s.lastCheck))}.` : ''}</p>
<form method="post" action="/update/auto"><input type="hidden" name="on" value="${U.autoEnabled() ? '0' : '1'}">
<button class="btn ${U.autoEnabled() ? 'bad' : 'pri'}" type="submit">${U.autoEnabled() ? 'Matikan update otomatis' : 'Nyalakan update otomatis'}</button></form></div>`;

    if (s.status === 'error') body += `<div class="flash err">${esc(s.error)}</div>`;
    if (s.dryInstalled) body += `<div class="flash warn">Mode uji: update ${esc(s.dryInstalled.version)} "dipasang" (${esc(s.dryInstalled.by)}) ${esc(fmtDate(s.dryInstalled.at))}. Installer tidak dijalankan.</div>`;
    if (s.status === 'checking') body += '<div class="card" data-refresh="2">Memeriksa versi baru…</div>';

    if (i) {
      if (!i.newer) {
        body += `<div class="card"><h2>SIPA sudah versi terbaru</h2><p class="muted">Versi terbaru: ${esc(i.latest)}${i.published ? ` (${esc(fmtDate(i.published.replace('T', ' ').slice(0, 16)))})` : ''}.</p></div>`;
      } else {
        const pct = s.total ? Math.floor((s.received / s.total) * 100) : 0;
        body += `<div class="card"><h2>Tersedia versi ${esc(i.latest)}</h2>
<p class="small muted">${esc(i.name || '')}${i.size ? ` · ${mb(i.size)}` : ''}</p>
${i.notes ? `<div class="notes" style="white-space:pre-wrap;background:#f7f9fa;border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:10px 0;max-height:260px;overflow:auto">${esc(i.notes)}</div>` : ''}
${s.status === 'downloading' ? `<div data-refresh="2"><p>Mengunduh… ${mb(s.received)}${s.total ? ` dari ${mb(s.total)} (${pct}%)` : ''}</p>
<div style="height:10px;background:#e8edf1;border-radius:5px"><div class="bar" style="width:${pct}%;height:10px"></div></div></div>` : ''}
${s.status === 'installing' ? `<p data-refresh="5"><b>Update sedang dipasang${s.by === 'otomatis' ? ' otomatis' : ''}.</b> SIPA akan menyala lagi sendiri dalam ± 1 menit.</p>` : ''}
${s.status === 'ready' && U.state.auto && U.autoEnabled() ? `<p class="small muted">Akan dipasang otomatis saat SIPA tidak dipakai petugas selama 10 menit. Atau pasang sekarang:</p>` : ''}
${s.status === 'ready' ? `<p>File update siap dan sudah diperiksa${s.sha256 ? ` (SHA-256 <span class="mono small">${esc(s.sha256.slice(0, 16))}…</span>)` : ''}.</p>
<form method="post" action="/update/install" data-confirm="Pasang update sekarang? Server berhenti sebentar (± 1 menit); petugas di PC/HP lain perlu memuat ulang halaman. Akan muncul pertanyaan izin Windows: pilih Yes / Ya.">
<button class="btn pri" type="submit">Pasang update ${esc(i.latest)}</button></form>` : ''}
${['checked', 'error'].includes(s.status) && i.url ? `<form method="post" action="/update/download"><button class="btn pri" type="submit">Unduh update</button></form>` : ''}
</div>`;
      }
    }
    body += `<div class="card"><h2>Update manual</h2><p class="small muted">Tanpa internet di komputer server: unduh <b>SIPA.exe</b> dari
situs resmi SIPA di komputer lain, salin ke komputer server (flashdisk),
lalu klik dua kali file itu. Data tetap aman.</p></div>`;
    page(c, 'Update aplikasi', 'settings', body);
  });

  app.post('/update/auto', (c) => {
    guard(c);
    const on = c.body.get('on') === '1';
    db.setSettings({ auto_update: on ? '1' : '0' });
    db.audit(c.user.id, on ? 'update.auto.on' : 'update.auto.off', 'app', null, null, c.ip);
    c.redirect('/update', on ? 'Update otomatis dinyalakan.' : 'Update otomatis dimatikan. Cek update manual dari halaman ini.');
  });

  app.post('/update/check', async (c) => {
    guard(c);
    try {
      const i = await U.check();
      db.audit(c.user.id, 'update.check', 'app', null, { latest: i.latest, current: VERSION }, c.ip);
      c.redirect('/update', i.newer ? `Versi baru ${i.latest} tersedia.` : 'SIPA sudah versi terbaru.');
    } catch (e) { c.redirect('/update', e.message, 'err'); }
  });

  app.post('/update/download', (c) => {
    guard(c);
    try { U.startDownload(log); } catch (e) { return c.redirect('/update', e.message, 'err'); }
    db.audit(c.user.id, 'update.download', 'app', null, { version: U.state.info.latest }, c.ip);
    c.redirect('/update');
  });

  app.post('/update/install', (c) => {
    guard(c);
    let r;
    try {
      if (U.state.status !== 'ready') throw new Error('File update belum siap. Unduh dulu.');
      backup.backupNow('sebelum-update');
      r = U.install('admin');
    } catch (e) { return c.redirect('/update', e.message, 'err'); }
    db.audit(c.user.id, 'update.install', 'app', null, { version: U.state.info.latest, dryRun: r.dryRun }, c.ip);
    log(`Update ${U.state.info.latest} dipasang oleh ${c.user.username}${r.dryRun ? ' (mode uji, installer tidak dijalankan)' : ''}`);
    page(c, 'Update aplikasi', 'settings', `<div class="card"><h2>Update sedang dipasang</h2>
<p>${r.dryRun ? '<b>Mode uji:</b> installer tidak dijalankan.' : 'Jendela installer SIPA terbuka. Jika muncul pertanyaan izin Windows, pilih <b>Yes / Ya</b>.'}</p>
<p class="muted">Server berhenti sebentar lalu SIPA terbuka lagi otomatis dengan versi ${esc(U.state.info.latest)}.</p></div>`);
  });
}

module.exports = { register };
