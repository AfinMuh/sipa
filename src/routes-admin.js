'use strict';
// Server petugas (port 7420, lihat config.js): login, form builder, pencatatan, kotak masuk, rekap, pengguna, pengaturan, backup
const fs = require('node:fs');
const { createApp, HttpError } = require('./http');
const db = require('./db');
const F = require('./forms');
const auth = require('./auth');
const ui = require('./ui');
const net = require('./net');
const backup = require('./backup');
const chat = require('./chat');
const A = require('./approval');
const R = require('./report');
const C = require('./charts');
const routesReport = require('./routes-report');
const addons = require('./addons');
const { QUOTE_CSS } = require('./quote-print');
const PT = require('./printtext');
const TEMPLATES = require('./templates');
const { buildXlsx } = require('./xlsx');
const { posterA4, slip, qrSvg, PRINT_CSS } = require('./print');
const { esc, fmtDate, fmtMonth, today, thisMonth, fromDatetimeLocal, toDatetimeLocal, VERSION } = require('./util');

const isLocal = (ip) => ip === '127.0.0.1' || ip === '::1';
const COOKIE = 'sipa_s';

function build({ log, shutdownKey, onShutdown }) {
  const app = createApp({ onError: (e) => log(`[petugas] ${e.stack || e.message}`) });

  // ------------------------------------------------------------------ aset
  app.get('/assets/app.css', (c) => c.send(200, ui.CSS, 'text/css; charset=utf-8'));
  app.get('/assets/app.js', (c) => c.send(200, ui.JS, 'text/javascript; charset=utf-8'));
  app.get('/assets/print.css', (c) => c.send(200, PRINT_CSS, 'text/css; charset=utf-8'));
  app.get('/assets/quote.css', (c) => c.send(200, QUOTE_CSS, 'text/css; charset=utf-8'));
  app.get('/favicon.ico', (c) => c.send(204, ''));

  // ------------------------------------------------------------------ kontrol lokal (update / stop)
  app.get('/_sipa/ping', (c) => c.json({ app: 'SIPA', version: VERSION }));
  app.post('/_sipa/shutdown', (c) => {
    if (!isLocal(c.ip) || (c.json_body || {}).key !== shutdownKey) throw new HttpError(403, 'Ditolak.');
    c.json({ ok: true });
    const why = (c.json_body || {}).reason === 'ui' ? 'dimatikan dari jendela aplikasi' : 'update';
    setTimeout(() => onShutdown(why), 200);
  });

  // ------------------------------------------------------------------ middleware
  app.use((c) => {
    if (c.path.startsWith('/assets/') || c.path.startsWith('/_sipa/') || c.path === '/favicon.ico') return false;
    const hasUser = !!db.q('SELECT 1 FROM users LIMIT 1').get();
    if (!hasUser) {
      if (c.path === '/setup') {
        if (!isLocal(c.ip)) {
          c.html(ui.bare('Setup', `<div class="card narrow"><h1>Belum disiapkan</h1>
<p>Setup awal hanya bisa dilakukan dari komputer server (PC A).</p>
<p>Di PC A, buka <b>http://localhost:${net.PORT_STAFF}</b></p></div>`), 403);
          return true;
        }
        return false;
      }
      c.redirect('/setup');
      return true;
    }
    if (c.path === '/setup') { c.redirect('/'); return true; }
    c.user = auth.userFromSession(c.cookies[COOKIE]);
    if (c.path === '/login') return false;
    if (!c.user) { c.redirect('/login'); return true; }
    // Aktivitas petugas (update otomatis menunggu SIPA senggang). Polling latar tidak dihitung.
    if (!/\/poll$|^\/chat\/unread$|^\/update$/.test(c.path)) require('./update').touch();
    return false;
  });

  const need = (c, role) => { if (!auth.can(c.user, role)) throw new HttpError(403, 'Anda tidak punya akses ke halaman ini.'); };
  // Operator hanya melihat & mengisi form yang dibagikan ke dia (Form → Distribusi)
  const inboxCount = (u) => {
    const ids = F.allowedFormIds(u);
    if (ids && !ids.length) return 0;
    return db.q(`SELECT COUNT(*) AS n FROM records WHERE status = 'baru'${ids ? ` AND form_id IN (${ids.join(',')})` : ''}`).get().n;
  };
  // Laporan, rekap & pengelolaan form: admin & viewer. Operator cukup mengisi.
  const needReports = (c) => { if (!auth.canReport(c.user)) throw new HttpError(403, 'Operator hanya bisa mengisi form. Laporan dibuka oleh admin atau viewer.'); };
  const needUse = (c, f) => {
    if (!F.canUse(c.user, f)) throw new HttpError(403, auth.can(c.user, 'operator') ? 'Form ini tidak dibagikan ke akun Anda. Hubungi admin.' : 'Anda tidak punya akses ke halaman ini.');
  };
  // Lihat data: semua kecuali operator, yang hanya boleh data form miliknya / yang harus ia setujui / yang ia buat
  const needSee = (c, r, f) => {
    if (c.user.role !== 'operator' || F.canUse(c.user, f) || r.created_by === c.user.id || (f.approval && A.canApprove(c.user, f).ok)) return;
    throw new HttpError(403, 'Data ini dari form yang tidak dibagikan ke akun Anda.');
  };
  const needOwner = (c) => { if (!c.user.is_owner) throw new HttpError(403, 'Hanya admin utama yang bisa melakukan ini.'); };
  const page = (c, title, active, body) => c.html(ui.layout(c, {
    title, active, body, inbox: inboxCount(c.user), chat: chat.unreadTotal(c.user.id), office: db.getSetting('office_name', ''),
    approvals: A.showMenu(c.user) ? A.pendingCount(c.user) : null,
    addons: { penawaran: addons.enabled('penawaran') },
  }));
  const formOr404 = (id) => {
    const f = F.getForm(id);
    if (!f) throw new HttpError(404, 'Form tidak ditemukan.');
    return f;
  };
  const recordOr404 = (id) => {
    const r = F.getRecord(id);
    if (!r) throw new HttpError(404, 'Data tidak ditemukan.');
    return r;
  };
  // Aksi yang bisa gagal karena validasi: tampilkan pesan, kembali ke halaman asal
  const attempt = (c, back, fn) => {
    try { return fn(); } catch (e) {
      if (e instanceof F.FormError) { c.redirect(back, e.message, 'err'); return undefined; }
      throw e;
    }
  };

  // Chat antar petugas: modul terpisah (src/routes-chat.js, domain di src/chat.js)
  require('./routes-chat').register(app, { page });
  // Update aplikasi dari GitHub Releases (src/routes-update.js, domain di src/update.js)
  require('./routes-update').register(app, { page, need, isLocal, log });
  // Laporan per form (src/routes-report.js) & persetujuan + delegasi (src/routes-approval.js)
  routesReport.register(app, { page, needReports });
  // Add-on Penawaran (src/routes-quote.js, domain src/quotes.js, cetak src/quote-print.js)
  require('./routes-quote').register(app, { page, need });
  const approvalRoutes = require('./routes-approval');
  approvalRoutes.register(app, { page, attempt });

  // ------------------------------------------------------------------ setup awal
  app.get('/setup', (c) => c.html(ui.bare('Setup SIPA', setupForm({}, null))));
  app.post('/setup', (c) => {
    const b = c.body;
    const v = Object.fromEntries(['office_name', 'office_address', 'name', 'username'].map((k) => [k, (b.get(k) || '').trim()]));
    const err = !v.office_name ? 'Nama kantor wajib diisi.'
      : !v.name ? 'Nama admin wajib diisi.'
      : auth.validateUsername(v.username) || auth.validatePassword(b.get('password'))
      || (b.get('password') !== b.get('password2') ? 'Konfirmasi password tidak sama.' : null);
    if (err) return c.html(ui.bare('Setup SIPA', setupForm(v, err)));
    db.tx(() => {
      const id = db.q(`INSERT INTO users (username, name, password_hash, role, is_owner, created_at) VALUES (?, ?, ?, 'admin', 1, ?)`)
        .run(v.username, v.name, auth.hashPassword(b.get('password')), new Date().toISOString().slice(0, 19).replace('T', ' ')).id;
      db.setSettings({ office_name: v.office_name, office_address: v.office_address });
      db.audit(id, 'setup.complete', 'user', id, null, c.ip);
      // Kantor baru dapat satu form contoh lengkap untuk berlatih
      F.saveForm(TEMPLATES.SAMPLE, id, null, c.ip);
    });
    const r = auth.login(v.username, b.get('password'), c.ip);
    c.setCookie(COOKIE, r.token);
    c.redirect('/', 'Setup selesai. Sudah ada satu form contoh untuk berlatih; buat form Anda sendiri di Form & Layanan.');
  });

  function setupForm(v, err) {
    return `<div class="card narrow" style="max-width:520px"><h1>Selamat datang di SIPA</h1>
<p class="muted">Isi sekali saja. Data tersimpan di komputer ini.</p>${err ? `<div class="flash err">${esc(err)}</div>` : ''}
<form method="post" action="/setup">
<h3>Kantor</h3>
<div class="field"><label for="o1">Nama kantor / instansi</label><input id="o1" type="text" name="office_name" value="${esc(v.office_name || '')}" required></div>
<div class="field"><label for="o2">Alamat (untuk kop cetak)</label><input id="o2" type="text" name="office_address" value="${esc(v.office_address || '')}"></div>
<h3>Akun admin</h3>
<div class="field"><label for="a1">Nama lengkap</label><input id="a1" type="text" name="name" value="${esc(v.name || '')}" required></div>
<div class="field"><label for="a2">Username</label><input id="a2" type="text" name="username" value="${esc(v.username || 'admin')}" required autocomplete="username"></div>
<div class="row"><div class="field"><label for="a3">Password</label><input id="a3" type="password" name="password" required autocomplete="new-password"></div>
<div class="field"><label for="a4">Ulangi password</label><input id="a4" type="password" name="password2" required autocomplete="new-password"></div></div>
<button class="btn pri" type="submit">Simpan &amp; mulai</button></form></div>`;
  }

  // ------------------------------------------------------------------ login
  app.get('/login', (c) => {
    if (c.user) return c.redirect('/');
    c.html(ui.bare('Masuk', loginForm('', null), c.flash));
  });
  app.post('/login', (c) => {
    const r = auth.login(c.body.get('username'), c.body.get('password'), c.ip);
    if (r.error) return c.html(ui.bare('Masuk', loginForm(c.body.get('username') || '', r.error)), 401);
    c.setCookie(COOKIE, r.token);
    c.redirect('/');
  });
  function loginForm(u, err) {
    return `<div class="card narrow"><h1>SIPA</h1><p class="muted">${esc(db.getSetting('office_name', ''))}</p>
${err ? `<div class="flash err">${esc(err)}</div>` : ''}
<form method="post" action="/login">
<div class="field"><label for="u">Username</label><input id="u" type="text" name="username" value="${esc(u)}" required autofocus autocomplete="username"></div>
<div class="field"><label for="p">Password</label><input id="p" type="password" name="password" required autocomplete="current-password"></div>
<button class="btn pri" type="submit">Masuk</button></form>
<p class="small muted" style="margin-top:14px">Lupa password? Minta admin mereset dari menu Pengguna.</p></div>`;
  }
  app.post('/logout', (c) => {
    auth.destroySession(c.cookies[COOKIE]);
    c.setCookie(COOKIE, '', { maxAge: 0 });
    c.redirect('/login');
  });

  // ------------------------------------------------------------------ beranda
  // Kartu form untuk dipilih (Catat data)
  function formCards(c, forms) {
    if (!forms.length) {
      return `<div class="card empty">${auth.can(c.user, 'admin') ? 'Belum ada form aktif. <a href="/forms/new">Buat form</a>.'
        : 'Belum ada form yang dibagikan ke akun Anda. Minta admin membagikan form di <b>Form &amp; Layanan → Ubah form → Distribusi</b>.'}</div>`;
    }
    const mine = Object.fromEntries(db.q(`SELECT form_id, COUNT(*) AS n FROM records WHERE created_by = ? AND substr(created_at, 1, 10) = ? GROUP BY form_id`)
      .all(c.user.id, today()).map((x) => [x.form_id, x.n]));
    return `${forms.length > 6 ? '<div class="fpick-search"><input type="search" placeholder="Cari form..." data-card-filter="fpicks" aria-label="Cari form"></div>' : ''}
<div class="fpicks" id="fpicks">${forms.map((f) => `<a class="fpick" href="/forms/${f.id}/input" data-name="${esc(f.title.toLowerCase())}">
<span class="fc-ic" aria-hidden="true">${esc((f.title.replace(/^contoh:\s*/i, '').trim()[0] || '?').toUpperCase())}</span>
<span class="fc-b"><b>${esc(f.title)}</b>${f.description ? `<small>${esc(f.description)}</small>` : ''}
<span class="fc-m">${f.is_sample ? '<span class="badge b-menunggu">Contoh</span>' : ''}${f.approval ? '<span class="badge b-menunggu">Perlu persetujuan</span>' : ''}${f.is_public ? '<span class="badge b-pub">Publik</span>' : ''}
<span class="mono small">${f.approval ? 'nomor setelah disetujui' : `berikutnya ${esc(F.nextNumberPreview(f))}`}</span>${mine[f.id] ? `<span class="small">· hari ini ${mine[f.id]} oleh Anda</span>` : ''}</span></span>
<span class="fc-go" aria-hidden="true">›</span></a>`).join('')}</div>`;
  }
  app.get('/catat', (c) => {
    need(c, 'operator');
    page(c, 'Catat Data', 'catat', `<p class="muted">Pilih form yang akan diisi. Panduan pengisian tampil di samping form.</p>${formCards(c, F.formsForUser(c.user))}`);
  });

  app.get('/', (c) => {
    if (c.user.role === 'operator') {
      const forms = F.formsForUser(c.user);
      const ids = F.allowedFormIds(c.user);
      const t = today();
      const myToday = db.q("SELECT COUNT(*) AS n FROM records WHERE created_by = ? AND substr(created_at, 1, 10) = ?").get(c.user.id, t).n;
      const baru = inboxCount(c.user);
      const appr = A.involved(c.user) ? A.pendingCount(c.user) : null;
      const recent = F.listRecords({ formIds: ids, perPage: 8 }).rows;
      return page(c, 'Beranda', 'home', `<div class="grid g3 kpis">
<div class="stat"><span class="stat-l">Saya catat hari ini</span><b>${C.fmtN(myToday)}</b></div>
<a class="stat link${baru ? ' k-warn' : ''}" href="/inbox"><span class="stat-l">Isian publik menunggu</span><b>${C.fmtN(baru)}</b><small>Buka Kotak Masuk ›</small></a>
${appr != null ? `<a class="stat link${appr ? ' k-warn' : ''}" href="/persetujuan"><span class="stat-l">Menunggu persetujuan saya</span><b>${C.fmtN(appr)}</b><small>Buka Persetujuan ›</small></a>`
    : `<div class="stat"><span class="stat-l">Form untuk saya</span><b>${C.fmtN(forms.length)}</b></div>`}
</div>
<div class="card"><div class="card-h"><h2>Catat data</h2><span class="muted small">pilih form</span></div>${formCards(c, forms)}</div>
<div class="card"><div class="card-h"><h2>Data terbaru</h2><a class="small" href="/data">Lihat semua ›</a></div>${recordsTable(recent, { showForm: true })}</div>`);
    }
    const t = today();
    const m = thisMonth();
    const n = (sql, ...a) => db.q(sql).get(...a).n;
    const todayN = n("SELECT COUNT(*) AS n FROM records WHERE status = 'tercatat' AND substr(COALESCE(processed_at, created_at), 1, 10) = ?", t);
    const monthN = n("SELECT COUNT(*) AS n FROM records WHERE status = 'tercatat' AND substr(COALESCE(processed_at, created_at), 1, 7) = ?", m);
    const baru = inboxCount();
    const s = db.getSettings();
    const forms = F.listForms();
    const recent = F.listRecords({ perPage: 8 }).rows;
    const lastB = s.last_backup_at;
    const backupWarn = !lastB || lastB.slice(0, 10) < t;
    const appr = A.involved(c.user) ? A.pendingCount(c.user) : null;
    const ov = R.overview({ from: R.addDays(t, -29), to: t });
    const body = `
${!forms.some((f) => !f.is_sample) && auth.can(c.user, 'admin') ? `<div class="card"><h2>Mulai dari sini</h2><ol>
<li>Coba dulu <b>form contoh</b> di bawah (Catat data): isi, lihat nomor keluar, cetak bukti.</li>
<li>Buat form pertama dari template di <a href="/forms/new">Form &amp; Layanan → Buat form</a>.</li>
<li>Tambahkan akun petugas di <a href="/users">Pengguna</a>.</li>
<li>Buka <a href="/akses">Cara Akses</a> untuk alamat yang diketik di PC lain.</li></ol></div>` : ''}
<div class="grid g4 kpis">
<div class="stat"><span class="stat-l">Tercatat hari ini</span><b>${C.fmtN(todayN)}</b></div>
<div class="stat"><span class="stat-l">Tercatat bulan ini</span><b>${C.fmtN(monthN)}</b></div>
${appr != null ? `<a class="stat link${appr ? ' k-warn' : ''}" href="/persetujuan"><span class="stat-l">Menunggu persetujuan saya</span><b>${C.fmtN(appr)}</b><small>Buka Persetujuan ›</small></a>`
    : `<a class="stat link${baru ? ' k-warn' : ''}" href="/inbox"><span class="stat-l">Isian publik menunggu</span><b>${C.fmtN(baru)}</b><small>Buka Kotak Masuk ›</small></a>`}
<a class="stat link${backupWarn ? ' k-warn' : ''}" href="/backup"><span class="stat-l">Backup terakhir</span><b class="stat-sm">${lastB ? esc(fmtDate(lastB)) : 'Belum pernah'}</b><small>${backupWarn ? 'Belum ada backup hari ini' : 'Aman'}</small></a>
</div>
<div class="card"><div class="card-h"><h2>Data masuk 30 hari terakhir</h2><span class="muted small">semua form · ${C.fmtN(ov.series.points.reduce((t, p) => t + p.v, 0))} data</span></div>
${C.columns(ov.series.points, { title: 'Data masuk 30 hari terakhir', height: 220 })}
${C.tableView(['Tanggal', 'Data masuk'], ov.series.points.map((p) => [p.label, p.v]))}</div>
<div class="grid g2">
<div class="card"><div class="card-h"><h2>Per form</h2><span class="muted small">30 hari terakhir</span></div>
${C.hbars(ov.perForm.map((x) => ({ label: x.title, v: x.n })), { unit: 'data' })}</div>
<div class="card"><div class="card-h"><h2>Status</h2><span class="muted small">30 hari terakhir</span></div>${C.segbar(routesReport.STATUS_PARTS(ov.status))}</div>
</div>
<div class="grid g2">
<div class="card"><div class="card-h"><h2>Catat data</h2>${auth.can(c.user, 'operator') ? '<a class="small" href="/catat">Semua form ›</a>' : ''}</div>${auth.can(c.user, 'operator')
    ? formCards(c, F.formsForUser(c.user).slice(0, 4)) : '<p class="muted small">Viewer hanya melihat data &amp; laporan.</p>'}</div>
<div class="card"><h2>Alamat akses</h2><p class="small muted">Ketik di browser PC lain:</p>
<div class="urlbox">${esc(net.staffUrl())}</div><p class="small" style="margin-top:8px"><a href="/akses">Lihat semua alamat &amp; QR</a></p></div>
</div>
<div class="card"><div class="card-h"><h2>Data terbaru</h2><a class="small" href="/data">Lihat semua ›</a></div>${recordsTable(recent, { showForm: true })}</div>`;
    page(c, 'Beranda', 'home', body);
  });

  // ------------------------------------------------------------------ tabel data
  const formCache = new Map();
  function cachedForm(id) {
    if (!formCache.has(id)) formCache.set(id, F.getForm(id));
    return formCache.get(id);
  }
  function recordsTable(rows, { showForm = false, form = null } = {}) {
    formCache.clear();
    if (!rows.length) return '<div class="empty">Belum ada data.</div>';
    const cols = form ? F.listColumns(form) : null;
    return `<div class="tablewrap"><table><thead><tr><th>Nomor</th>${showForm ? '<th>Form</th>' : ''}
${cols ? cols.map((f) => `<th>${esc(f.label)}</th>`).join('') : '<th>Ringkasan</th>'}<th>Waktu</th><th>Status</th></tr></thead><tbody>
${rows.map((r) => {
    const fm = form || cachedForm(r.form_id);
    const vals = cols
      ? cols.map((f) => `<td>${esc(F.displayValue(r.answers[f.field_key]))}</td>`).join('')
      : `<td>${esc(F.listColumns(fm).map((f) => F.displayValue(r.answers[f.field_key])).filter(Boolean).join(' · '))}</td>`;
    return `<tr class="${r.status === 'batal' ? 'void' : ''}"><td class="keep"><a href="/records/${r.id}"><b class="mono">${esc(r.record_number || r.reg_code || '#' + r.id)}</b></a>
${r.source === 'publik' ? ' <span class="badge b-pub">publik</span>' : ''}</td>${showForm ? `<td>${esc(r.form_title || fm.title)}</td>` : ''}
${vals}<td class="small">${esc(fmtDate(r.created_at))}</td><td class="keep">${ui.badge(r.status)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  }

  function filterBar(c, action, { forms = null, status = true } = {}) {
    const q = c.query;
    const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
    return `<form class="filters noprint" method="get" action="${action}">
${forms ? `<div><label class="small">Form</label><select name="form">${opt('', 'Semua form', q.get('form') || '')}${forms.map((f) => opt(String(f.id), f.title, q.get('form') || '')).join('')}</select></div>` : ''}
${status ? `<div><label class="small">Status</label><select name="status">${opt('', 'Semua', q.get('status') || '')}${Object.entries(F.STATUS_LABEL).map(([k, l]) => opt(k, l, q.get('status') || '')).join('')}</select></div>` : ''}
<div><label class="small">Dari</label><input type="date" name="from" value="${esc(q.get('from') || '')}"></div>
<div><label class="small">Sampai</label><input type="date" name="to" value="${esc(q.get('to') || '')}"></div>
<div><label class="small">Cari</label><input type="text" name="q" value="${esc(q.get('q') || '')}" placeholder="Nomor, nama, ..."></div>
<button class="btn" type="submit">Terapkan</button></form>`;
  }
  const filtersFrom = (c) => ({
    status: c.query.get('status') || null, search: c.query.get('q') || '',
    from: c.query.get('from') || null, to: c.query.get('to') || null,
    page: Math.max(1, Number(c.query.get('page')) || 1),
  });
  const keepQuery = (c) => {
    const p = new URLSearchParams(c.query);
    p.delete('page');
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  // ------------------------------------------------------------------ kotak masuk & semua data
  app.get('/inbox', (c) => {
    const list = F.listRecords({ status: 'baru', formIds: F.allowedFormIds(c.user), page: Math.max(1, Number(c.query.get('page')) || 1) });
    page(c, 'Kotak Masuk', 'inbox', `<p class="muted">Isian dari form publik yang belum diproses. Buka satu per satu untuk
<b>Proses</b> (dapat nomor resmi) atau <b>Tolak</b>.</p>${recordsTable(list.rows, { showForm: true })}${ui.pager('/inbox', list.page, list.pages)}`);
  });

  app.get('/data', (c) => {
    const ids = F.allowedFormIds(c.user);
    const forms = F.listForms().filter((x) => !ids || ids.includes(x.id));
    const f = filtersFrom(c);
    const list = F.listRecords({ ...f, formIds: ids, formId: c.query.get('form') || null });
    page(c, 'Semua Data', 'data', `${filterBar(c, '/data', { forms })}
<p class="small muted">${list.total} data</p>${recordsTable(list.rows, { showForm: true })}${ui.pager('/data' + keepQuery(c), list.page, list.pages)}`);
  });

  // ------------------------------------------------------------------ form & layanan
  app.get('/forms', (c) => {
    if (c.user.role === 'operator') return c.redirect('/catat');
    const forms = F.listForms();
    const isAdmin = auth.can(c.user, 'admin');
    page(c, 'Form & Layanan', 'forms', `
${isAdmin ? '<div class="actions" style="margin-bottom:14px"><a class="btn pri" href="/forms/new">+ Buat form</a></div>' : ''}
${forms.length ? `<div class="tablewrap"><table><thead><tr><th>Form</th><th>Jenis</th><th>Nomor berikutnya</th><th class="num">Tercatat</th><th class="num">Menunggu</th><th></th></tr></thead><tbody>
${forms.map((f) => `<tr><td><a href="/forms/${f.id}"><b>${esc(f.title)}</b></a>${f.is_sample ? ' <span class="badge b-menunggu">Contoh</span>' : ''}${f.is_active ? '' : ' <span class="badge b-ditolak">nonaktif</span>'}
<div class="small muted">${f.distrib_json ? `Dibagikan ke ${F.parseIds(f.distrib_json).length} operator` : 'Semua operator'}</div></td>
<td>${f.is_public ? '<span class="badge b-pub">Publik + QR</span>' : '<span class="badge b-int">Internal</span>'}${f.approval ? ' <span class="badge b-menunggu">Perlu persetujuan</span>' : ''}</td>
<td class="mono small">${esc(F.nextNumberPreview(f))}</td><td class="num">${f.n_tercatat}</td><td class="num">${(f.n_baru + f.n_menunggu) || ''}</td>
<td class="actions">${f.is_active && auth.can(c.user, 'operator') ? `<a class="btn sm" href="/forms/${f.id}/input">+ Catat</a>` : ''}
<a class="btn sm" href="/forms/${f.id}/laporan">Laporan</a>
${f.is_public ? `<a class="btn sm" href="/forms/${f.id}/poster">Cetak QR</a>` : ''}
${isAdmin ? `<a class="btn sm" href="/forms/${f.id}/edit">Ubah</a>` : ''}</td></tr>`).join('')}
</tbody></table></div>` : `<div class="card empty">Belum ada form.${isAdmin ? ' <a href="/forms/new">Buat dari template</a>.' : ''}</div>`}`);
  });

  function editorFields(form) {
    return form.fields.map((f) => ({
      key: f.field_key, type: f.type, label: f.label, required: !!f.required, help_text: f.help_text || '',
      placeholder: f.placeholder || '', options: f.options, min_select: f.min_select, max_select: f.max_select,
      show_in_list: !!f.show_in_list,
    }));
  }
  function defFromBody(b) {
    let fields = [];
    try { fields = JSON.parse(b.get('fields_json') || '[]'); } catch { fields = []; }
    return {
      title: b.get('title'), description: b.get('description'), is_public: b.get('is_public') === '1',
      number_code: b.get('number_code'), number_format: b.get('number_format'), number_reset: b.get('number_reset'),
      number_pad: b.get('number_pad'), reg_prefix: b.get('reg_prefix'), success_message: b.get('success_message'),
      consent_text: b.get('consent_text'), open_at: fromDatetimeLocal(b.get('open_at')), close_at: fromDatetimeLocal(b.get('close_at')),
      max_responses: b.get('max_responses'), one_per_device: b.get('one_per_device') === '1', fields,
      approval: b.get('approval') === '1', approvers: b.getAll('approvers'),
      distrib_all: b.get('distrib') !== 'pilih', distrib: b.getAll('distrib_users'), guide_text: b.get('guide_text'),
    };
  }

  function editorPage(c, { def, fields, formId = null, error = null, hasData = false }) {
    const sel = (name, opts, cur) => `<select id="${name}" name="${name}">${opts.map(([v, l]) => `<option value="${v}"${String(cur) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const val = (k, d = '') => esc(def[k] ?? d);
    const distribAll = def.distrib_all !== undefined ? def.distrib_all : !def.distrib;
    const distribIds = (def.distrib_all !== undefined ? def.distrib : def.distrib || []).map(Number);
    const operators = db.q("SELECT id, name, username FROM users WHERE active = 1 AND role = 'operator' ORDER BY name").all();
    const body = `${error ? `<div class="flash err">${esc(error)}</div>` : ''}
${hasData ? '<div class="flash warn">Form ini sudah punya data. Field yang dihapus tidak hilang dari data lama, hanya disembunyikan dari form.</div>' : ''}
<form id="form-editor" method="post" action="${formId ? `/forms/${formId}/edit` : '/forms/new'}">
<input type="hidden" name="fields_json" id="fields_json">
<div class="card"><h2>Informasi form</h2>
<div class="field"><label for="title">Judul form</label><input id="title" type="text" name="title" value="${val('title')}" maxlength="120" required></div>
<div class="field"><label for="description">Deskripsi (tampil di atas form & poster)</label><textarea id="description" name="description">${val('description')}</textarea></div>
<label class="choice" style="max-width:520px"><input type="checkbox" id="is_public" name="is_public" value="1"${def.is_public ? ' checked' : ''}>
<span><b>Form publik</b> — bisa diisi pengunjung dari HP lewat QR di jaringan kantor. Isian masuk Kotak Masuk dulu.</span></label>
</div>
<div class="card"><h2>Penomoran resmi</h2>
<div class="row"><div class="field"><label for="number_code">Kode</label><input id="number_code" type="text" name="number_code" value="${val('number_code')}" maxlength="12" placeholder="mis. SKU"></div>
<div class="field"><label for="number_format">Format</label><input id="number_format" type="text" name="number_format" value="${val('number_format', '{KODE}/{NO}/{ROMAWI}/{THN}')}"></div>
<div class="field"><label for="number_pad">Digit nomor</label><input id="number_pad" type="number" name="number_pad" min="1" max="8" value="${val('number_pad', 4)}"></div>
<div class="field"><label for="number_reset">Nomor kembali ke 1</label>${sel('number_reset', [['tahunan', 'Setiap tahun'], ['bulanan', 'Setiap bulan'], ['tidak', 'Tidak pernah']], def.number_reset || 'tahunan')}</div></div>
<p class="small muted">Kode: {KODE} {NO} {ROMAWI} (bulan I–XII) {BLN} (01–12) {THN} {TGL}. Contoh nomor pertama: <span class="preview-num" id="num_preview"></span></p>
</div>
<div class="card"><h2>Persetujuan</h2>
<label class="choice"><input type="radio" name="approval" value="0"${def.approval ? '' : ' checked'} data-approval>
<span><b>Langsung tercatat</b> — nomor resmi keluar saat petugas menyimpan / memproses.</span></label>
<label class="choice"><input type="radio" name="approval" value="1"${def.approval ? ' checked' : ''} data-approval>
<span><b>Butuh persetujuan</b> — data menunggu keputusan penyetuju; nomor resmi keluar setelah disetujui.</span></label>
<div class="approval-only field" style="margin-top:10px"><label>Penyetuju <span class="req">*</span></label>
<p class="help">Salah satu dari mereka cukup. Penyetuju bisa mewakilkan (delegasi) ke akun lain lewat menu Persetujuan.</p>
<div class="checks">${db.q('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name').all().map((u) => `<label class="choice"><input type="checkbox" name="approvers" value="${u.id}"${(def.approvers || []).map(Number).includes(u.id) ? ' checked' : ''}> <span>${esc(u.name)} <span class="muted small">${esc(auth.ROLE_LABEL[u.role])}</span></span></label>`).join('')}</div></div>
</div>
<div class="card"><h2>Distribusi ke operator</h2>
<p class="help">Operator hanya melihat &amp; mengisi form yang dibagikan ke dia. Admin selalu bisa memakai semua form.</p>
<label class="choice"><input type="radio" name="distrib" value="semua"${distribAll ? ' checked' : ''} data-distrib>
<span><b>Semua operator</b> — termasuk operator yang ditambahkan nanti.</span></label>
<label class="choice"><input type="radio" name="distrib" value="pilih"${distribAll ? '' : ' checked'} data-distrib>
<span><b>Operator tertentu</b> — pilih siapa saja.</span></label>
<div class="distrib-only field" style="margin-top:10px">${operators.length ? `<div class="checks">${operators.map((u) => `<label class="choice"><input type="checkbox" name="distrib_users" value="${u.id}"${distribIds.includes(u.id) ? ' checked' : ''}> <span>${esc(u.name)} <span class="muted small">${esc(u.username)}</span></span></label>`).join('')}</div>`
    : '<p class="small muted">Belum ada akun operator aktif. Tambahkan di <a href="/users">Pengguna</a>.</p>'}</div>
</div>
<div class="card"><h2>Panduan untuk operator</h2>
<p class="help">Tampil di samping form saat operator mengisi. Kosong = panduan umum otomatis.
Format: baris <b># Judul</b>, daftar <b>- poin</b> atau <b>1. langkah</b>, <b>**tebal**</b>, baris <b>! catatan penting</b>.</p>
<div class="field"><textarea id="guide_text" name="guide_text" rows="10" maxlength="6000" placeholder="# Sebelum mengisi&#10;- Siapkan dokumen ...&#10;# Langkah&#10;1. ...">${val('guide_text')}</textarea></div>
</div>
<div class="card pub-only"><h2>Pengaturan form publik</h2>
<div class="row"><div class="field"><label for="reg_prefix">Awalan kode pendaftaran</label><input id="reg_prefix" type="text" name="reg_prefix" value="${val('reg_prefix', 'REG')}" maxlength="8"></div>
<div class="field"><label for="max_responses">Kuota isian (kosong = tanpa batas)</label><input id="max_responses" type="number" min="1" name="max_responses" value="${val('max_responses')}"></div></div>
<div class="row"><div class="field"><label for="open_at">Dibuka mulai (opsional)</label><input id="open_at" type="datetime-local" name="open_at" value="${esc(toDatetimeLocal(def.open_at))}"></div>
<div class="field"><label for="close_at">Ditutup pada (opsional)</label><input id="close_at" type="datetime-local" name="close_at" value="${esc(toDatetimeLocal(def.close_at))}"></div></div>
<label class="choice" style="max-width:520px"><input type="checkbox" name="one_per_device" value="1"${def.one_per_device ? ' checked' : ''}><span>Satu isian per HP (cocok untuk survei / daftar hadir)</span></label>
<div class="field"><label for="success_message">Pesan setelah kirim</label><input id="success_message" type="text" name="success_message" value="${val('success_message', 'Terima kasih. Tunjukkan kode pendaftaran ini ke petugas.')}"></div>
<div class="field"><label for="consent_text">Teks persetujuan data (UU PDP)</label><textarea id="consent_text" name="consent_text">${val('consent_text', F.DEFAULT_CONSENT)}</textarea></div>
</div>
<div class="card"><h2>Pertanyaan</h2><div id="builder"></div>
<div class="addbar"><select id="add_type" style="width:auto">${Object.entries(F.FIELD_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
<button class="btn" type="button" id="add_btn">+ Tambah</button></div></div>
<script type="application/json" id="types-data">${JSON.stringify(F.FIELD_TYPES).replace(/</g, '\\u003c')}</script>
<script type="application/json" id="fields-data">${JSON.stringify(fields).replace(/</g, '\\u003c')}</script>
<div class="actions"><button class="btn pri" type="submit">Simpan form</button><a class="btn" href="${formId ? `/forms/${formId}` : '/forms'}">Batal</a></div>
</form>`;
    page(c, formId ? 'Ubah Form' : 'Buat Form', 'forms', body);
  }

  app.get('/forms/new', (c) => {
    need(c, 'admin');
    const t = TEMPLATES[c.query.get('template')];
    if (!t) {
      return page(c, 'Buat Form', 'forms', `<p class="muted">Pilih titik awal. Semua bisa diubah setelahnya.</p>
<div class="grid g3">${Object.entries(TEMPLATES).map(([k, v]) => `<a class="card" style="text-decoration:none;color:inherit" href="/forms/new?template=${k}">
<b>${esc(v.name)}</b><p class="small muted" style="margin:4px 0 0">${esc(v.desc)}</p></a>`).join('')}</div>`);
    }
    editorPage(c, { def: t.def, fields: t.def.fields });
  });
  app.post('/forms/new', (c) => {
    need(c, 'admin');
    const def = defFromBody(c.body);
    try {
      const f = F.saveForm(def, c.user.id, null, c.ip);
      c.redirect(`/forms/${f.id}`, `Form "${f.title}" dibuat.${f.is_public ? ' Cetak poster QR dari halaman ini.' : ''}`);
    } catch (e) {
      if (!(e instanceof F.FormError)) throw e;
      editorPage(c, { def, fields: def.fields, error: e.details?.list ? e.details.list.join(' ') : e.message });
    }
  });
  app.get('/forms/:id/edit', (c) => {
    need(c, 'admin');
    const f = formOr404(c.params.id);
    editorPage(c, { def: f, fields: editorFields(f), formId: f.id, hasData: !!db.q('SELECT 1 FROM records WHERE form_id = ?').get(f.id) });
  });
  app.post('/forms/:id/edit', (c) => {
    need(c, 'admin');
    const f = formOr404(c.params.id);
    const def = defFromBody(c.body);
    try {
      F.saveForm(def, c.user.id, f.id, c.ip);
      c.redirect(`/forms/${f.id}`, 'Form disimpan.');
    } catch (e) {
      if (!(e instanceof F.FormError)) throw e;
      editorPage(c, { def, fields: def.fields, formId: f.id, error: e.details?.list ? e.details.list.join(' ') : e.message });
    }
  });
  app.post('/forms/:id/toggle', (c) => {
    need(c, 'admin');
    const f = formOr404(c.params.id);
    F.setFormActive(f.id, !f.is_active, c.user.id, c.ip);
    c.redirect(`/forms/${f.id}`, f.is_active ? 'Form dinonaktifkan.' : 'Form diaktifkan.');
  });

  app.get('/forms/:id', (c) => {
    needReports(c);
    const f = formOr404(c.params.id);
    const filters = filtersFrom(c);
    const list = F.listRecords({ ...filters, formId: f.id });
    const counts = Object.fromEntries(db.q('SELECT status, COUNT(*) AS n FROM records WHERE form_id = ? GROUP BY status').all(f.id).map((r) => [r.status, r.n]));
    const tab = (st, label) => {
      const p = new URLSearchParams(c.query); p.delete('page');
      if (st) p.set('status', st); else p.delete('status');
      return `<a class="${(filters.status || '') === st ? 'on' : ''}" href="/forms/${f.id}?${p}">${label}${counts[st] ? ` (${counts[st]})` : ''}</a>`;
    };
    const exportQ = new URLSearchParams(c.query); exportQ.delete('page');
    page(c, f.title, 'forms', `
<div class="actions" style="margin-bottom:14px">
${f.is_active && auth.can(c.user, 'operator') ? `<a class="btn pri" href="/forms/${f.id}/input">+ Catat data</a>` : ''}
<a class="btn" href="/forms/${f.id}/export?${exportQ}">Export Excel</a>
<a class="btn" href="/forms/${f.id}/laporan">Laporan &amp; grafik</a>
${f.is_public ? `<a class="btn" href="/forms/${f.id}/poster">Cetak QR A4</a>` : ''}
${auth.can(c.user, 'admin') ? `<a class="btn" href="/forms/${f.id}/edit">Ubah form</a><a class="btn" href="/forms/${f.id}/teks-cetak">Teks cetak</a>
<form method="post" action="/forms/${f.id}/toggle" data-confirm="${f.is_active ? 'Nonaktifkan form ini? Data lama tetap ada.' : 'Aktifkan form ini?'}"><button class="btn ${f.is_active ? 'bad' : ''}" type="submit">${f.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button></form>` : ''}
</div>
${f.is_sample ? '<div class="flash warn">Ini <b>form contoh</b> untuk berlatih. Nonaktifkan bila sudah tidak perlu; data latihannya bisa dihapus admin utama.</div>' : ''}
<p class="small muted">Dipakai oleh: <b>${f.distrib ? esc(db.q(`SELECT name FROM users WHERE id IN (${f.distrib.join(',') || 0}) ORDER BY name`).all().map((u) => u.name).join(', ')) : 'semua operator'}</b></p>
<p class="small muted">${f.approval ? `<span class="badge b-menunggu">Perlu persetujuan</span> Penyetuju: ${esc(A.approverNames(f).join(', '))} · ` : ''}${f.is_public ? `Form publik: <span class="mono">${esc(net.publicUrl())}/f/${esc(f.slug)}</span> · ` : ''}Nomor berikutnya: <span class="preview-num">${esc(F.nextNumberPreview(f))}</span>${f.is_active ? '' : ' · <b>Nonaktif</b>'}</p>
<div class="tabs">${tab('', 'Semua')}${f.is_public ? tab('baru', 'Baru') : ''}${f.approval || counts.menunggu ? tab('menunggu', 'Menunggu persetujuan') : ''}${tab('tercatat', 'Tercatat')}${f.is_public || f.approval || counts.ditolak ? tab('ditolak', 'Ditolak') : ''}${tab('batal', 'Batal')}</div>
${filterBar(c, `/forms/${f.id}`, { status: false }).replace('</form>', `${filters.status ? `<input type="hidden" name="status" value="${esc(filters.status)}">` : ''}</form>`)}
<p class="small muted">${list.total} data</p>
${recordsTable(list.rows, { form: f })}${ui.pager(`/forms/${f.id}${keepQuery(c)}`, list.page, list.pages)}`);
  });

  app.get('/forms/:id/export', (c) => {
    needReports(c);
    const f = formOr404(c.params.id);
    const { rows } = F.exportRows(f.id, filtersFrom(c));
    const buf = buildXlsx([{ name: f.title, rows }]);
    db.audit(c.user.id, 'form.export', 'form', f.id, { rows: rows.length - 1 }, c.ip);
    const name = `${f.slug}_${today()}.xlsx`;
    c.send(200, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { 'Content-Disposition': `attachment; filename="${name}"` });
  });

  app.get('/forms/:id/poster', async (c) => {
    const f = formOr404(c.params.id);
    if (c.user.role === 'operator') needUse(c, f);
    if (!f.is_public) throw new HttpError(400, 'Poster QR hanya untuk form publik.');
    c.html(await posterA4(f, db.getSettings(), net.publicUrl(), `/forms/${f.id}`,
      auth.can(c.user, 'admin') ? `/forms/${f.id}/teks-cetak` : null));
  });

  // ------------------------------------------------------------------ teks cetak (poster & bukti)
  const PT_HELP = `<p class="small muted">Kolom kosong = memakai teks yang tampil samar di kolom itu (bawaan).
Tulis <b>**kata**</b> untuk huruf tebal. Isi <b>-</b> (tanda minus saja) untuk menyembunyikan bagian itu.</p>`;
  app.get('/forms/:id/teks-cetak', (c) => {
    need(c, 'admin');
    const f = formOr404(c.params.id);
    const groups = f.is_public ? ['poster', 'slip'] : ['slip'];
    page(c, `Teks cetak: ${f.title}`, 'forms', `<p class="muted">Teks pada ${f.is_public ? 'poster QR A4 dan ' : ''}bukti pencatatan form ini.
Bawaan untuk semua form diatur di <a href="/settings/teks-cetak">Pengaturan → Teks cetak</a>.</p>${PT_HELP}
<form method="post" action="/forms/${f.id}/teks-cetak">${PT.editorHtml({ form: f, values: PT.formTexts(f), groups })}
<div class="actions"><button class="btn pri" type="submit">Simpan</button>
${f.is_public ? `<a class="btn" href="/forms/${f.id}/poster">Lihat poster</a>` : ''}<a class="btn" href="/forms/${f.id}">Kembali</a></div></form>`);
  });
  app.post('/forms/:id/teks-cetak', (c) => {
    need(c, 'admin');
    const f = formOr404(c.params.id);
    try { PT.saveForm(f.id, c.body, c.user.id, c.ip); } catch (e) { return c.redirect(`/forms/${f.id}/teks-cetak`, e.message, 'err'); }
    c.redirect(`/forms/${f.id}/teks-cetak`, 'Teks cetak disimpan.');
  });
  app.get('/settings/teks-cetak', (c) => {
    need(c, 'admin');
    page(c, 'Teks cetak (bawaan semua form)', 'settings', `<p class="muted">Berlaku untuk semua form, kecuali form yang punya teks sendiri
(buka form → <b>Teks cetak</b>). Judul dan deskripsi diambil dari masing-masing form.</p>${PT_HELP}
<form method="post" action="/settings/teks-cetak">${PT.editorHtml({ values: PT.globalTexts() })}
<div class="actions"><button class="btn pri" type="submit">Simpan</button><a class="btn" href="/settings">Kembali</a></div></form>`);
  });
  app.post('/settings/teks-cetak', (c) => {
    need(c, 'admin');
    try { PT.saveGlobal(c.body, c.user.id, c.ip); } catch (e) { return c.redirect('/settings/teks-cetak', e.message, 'err'); }
    c.redirect('/settings/teks-cetak', 'Teks cetak disimpan.');
  });

  // ------------------------------------------------------------------ input petugas
  function inputPage(c, f, values = {}, errors = {}, message = null, recordId = null) {
    page(c, recordId ? `Ubah data` : `Catat: ${f.title}`, c.user.role === 'admin' ? 'forms' : 'catat', `
${message ? `<div class="flash err">${esc(message)}</div>` : ''}
${f.is_sample && !recordId ? '<div class="flash warn">Ini <b>form contoh</b> untuk berlatih. Silakan isi sebebasnya; nomornya terpisah dari form sungguhan.</div>' : ''}
<div class="input-layout"><div class="input-main">
${recordId ? '' : f.approval
    ? `<div class="flash warn">Form ini butuh persetujuan (${esc(A.approverNames(f).join(', '))}). Nomor resmi diberikan setelah disetujui.</div>`
    : `<p class="muted">Nomor yang akan didapat: <span class="preview-num">${esc(F.nextNumberPreview(f))}</span> (final saat disimpan)</p>`}
<div class="card"><form method="post" action="${recordId ? `/records/${recordId}/edit` : `/forms/${f.id}/input`}" novalidate>
${ui.renderFields(f, values, errors)}
<div class="actions"><button class="btn pri" type="submit">${recordId ? 'Simpan perubahan' : f.approval ? 'Simpan &amp; ajukan persetujuan' : 'Simpan &amp; ambil nomor'}</button>
<a class="btn" href="${recordId ? `/records/${recordId}` : auth.canReport(c.user) ? `/forms/${f.id}` : '/catat'}">Batal</a></div></form></div></div>
${ui.guidePanel(f)}</div>`);
  }
  app.get('/forms/:id/input', (c) => {
    need(c, 'operator');
    const f = formOr404(c.params.id);
    needUse(c, f);
    if (!f.is_active) return c.redirect(auth.canReport(c.user) ? `/forms/${f.id}` : '/catat', 'Form ini sedang nonaktif.', 'err');
    inputPage(c, f);
  });
  app.post('/forms/:id/input', (c) => {
    need(c, 'operator');
    const f = formOr404(c.params.id);
    needUse(c, f);
    const raw = F.answersFromBody(f, c.body);
    try {
      const r = F.createInternal(f.id, raw, c.user.id, c.ip);
      c.redirect(`/records/${r.id}`, r.pending ? 'Tersimpan dan diajukan untuk persetujuan.' : `Tersimpan dengan nomor ${r.record_number}.`);
    } catch (e) {
      if (!(e instanceof F.FormError)) throw e;
      inputPage(c, f, raw, e.details && !e.details.list ? e.details : {}, e.message);
    }
  });

  // ------------------------------------------------------------------ detail data
  app.get('/records/:id', (c) => {
    const r = recordOr404(c.params.id);
    const f = F.getForm(r.form_id, { includeArchived: true });
    needSee(c, r, f);
    const op = auth.can(c.user, 'operator');
    const history = db.q(`SELECT a.*, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.entity = 'record' AND a.entity_id = ? ORDER BY a.id`).all(r.id);
    const LABEL = { 'record.create': 'Dicatat petugas', 'record.submit_public': 'Dikirim lewat form publik', 'record.process': 'Diproses',
      'record.reject': 'Ditolak', 'record.void': 'Dibatalkan', 'record.edit': 'Diubah', 'record.submit_approval': 'Diverifikasi, diajukan persetujuan',
      'record.approve': 'Disetujui', 'record.approval_reject': 'Ditolak penyetuju', 'record.restore': 'Dipulihkan dari data terhapus' };
    const fa = F.getForm(r.form_id);
    const fields = f.fields.filter((x) => x.type !== 'section' && (!x.archived || r.answers[x.field_key] !== undefined));
    const actions = [];
    if (op && r.status === 'baru') {
      actions.push(`<form method="post" action="/records/${r.id}/process" class="actions"><input type="text" name="note" placeholder="Catatan (opsional)" style="width:220px">
<button class="btn ok" type="submit">${fa.approval ? 'Proses &amp; ajukan persetujuan' : 'Proses &amp; beri nomor'}</button></form>`);
      actions.push(`<form method="post" action="/records/${r.id}/reject" class="actions" data-confirm="Tolak isian ini?"><input type="text" name="reason" placeholder="Alasan penolakan" required style="width:220px">
<button class="btn bad" type="submit">Tolak</button></form>`);
    }
    if (op && ['baru', 'menunggu', 'tercatat'].includes(r.status)) actions.push(`<a class="btn" href="/records/${r.id}/edit">Ubah isian</a>`);
    if (['tercatat', 'batal'].includes(r.status)) actions.push(`<a class="btn" href="/records/${r.id}/print">Cetak bukti</a>`);
    if (op && r.status === 'tercatat') {
      actions.push(`<form method="post" action="/records/${r.id}/void" class="actions" data-confirm="Batalkan data ini? Nomor tetap terpakai dan tidak bisa dipakai ulang.">
<input type="text" name="reason" placeholder="Alasan pembatalan" required style="width:220px"><button class="btn bad" type="submit">Batalkan</button></form>`);
    }
    if (c.user.is_owner) {
      actions.push(`<button class="btn bad" type="button" data-dialog="del-dlg">Hapus data</button>`);
    }
    const delDlg = c.user.is_owner ? `<dialog class="dlg" id="del-dlg" aria-labelledby="del-t"><form method="post" action="/records/${r.id}/delete">
<div class="dlg-b"><span class="dlg-ic">${ui.icon('trash')}</span><div><h2 id="del-t">Hapus data ini?</h2>
<p>Data hilang dari daftar, laporan, dan rekap. Nomor <b>${esc(r.record_number || r.reg_code || '#' + r.id)}</b> tetap terpakai (tidak diberikan ke data lain).
Data bisa dipulihkan dari <b>Data Terhapus</b>.</p>
<div class="field" style="margin-top:10px"><label for="del-reason">Alasan menghapus <span class="req">*</span></label><input id="del-reason" type="text" name="reason" required maxlength="300" placeholder="mis. data latihan / dobel input"></div></div></div>
<div class="dlg-f"><button class="btn" type="button" data-dialog-close autofocus>Batal</button><button class="btn danger" type="submit">Ya, hapus</button></div></form></dialog>` : '';
    page(c, r.record_number || r.reg_code || `Data #${r.id}`, 'data', `${delDlg}
<p>${ui.badge(r.status)} ${auth.canReport(c.user) ? `<a href="/forms/${f.id}">${esc(f.title)}</a>` : esc(f.title)}</p>
${approvalRoutes.decisionBox(r, fa, c.user)}
${actions.length ? `<div class="card noprint"><div class="actions" style="gap:12px">${actions.join('')}</div></div>` : ''}
<div class="grid g2">
<div class="card"><h2>Isian</h2><dl class="kv">${fields.map((x) => `<dt>${esc(x.label)}${x.archived ? ' <span class="small">(diarsipkan)</span>' : ''}</dt><dd>${esc(F.displayValue(r.answers[x.field_key])) || '<span class="muted">—</span>'}</dd>`).join('')}</dl></div>
<div class="card"><h2>Keterangan</h2><dl class="kv">
<dt>Nomor resmi</dt><dd class="mono">${esc(r.record_number || '—')}</dd>
${r.reg_code ? `<dt>Kode pendaftaran</dt><dd class="mono">${esc(r.reg_code)}</dd>` : ''}
<dt>Sumber</dt><dd>${r.source === 'publik' ? 'Form publik (HP pengunjung)' : 'Petugas'}</dd>
<dt>Masuk</dt><dd>${esc(fmtDate(r.created_at))}${r.created_by_name ? ` oleh ${esc(r.created_by_name)}` : ''}</dd>
${r.processed_at && r.source === 'publik' ? `<dt>Diproses</dt><dd>${esc(fmtDate(r.processed_at))} oleh ${esc(r.processed_by_name || '')}</dd>` : ''}
${r.note ? `<dt>Catatan</dt><dd>${esc(r.note)}</dd>` : ''}
${r.approval_at ? `<dt>${r.status === 'ditolak' ? 'Ditolak penyetuju' : 'Disetujui'}</dt><dd>${esc(fmtDate(r.approval_at))} oleh ${esc(r.approval_by_name || '')}${r.approval_for_name ? ` <span class="badge b-menunggu">a.n. ${esc(r.approval_for_name)}</span>` : ''}</dd>` : ''}
${r.approval_note ? `<dt>Catatan persetujuan</dt><dd>${esc(r.approval_note)}</dd>` : ''}
${r.reject_reason ? `<dt>Alasan ditolak</dt><dd>${esc(r.reject_reason)}</dd>` : ''}
${r.void_reason ? `<dt>Alasan batal</dt><dd>${esc(r.void_reason)} (${esc(r.voided_by_name || '')}, ${esc(fmtDate(r.voided_at))})</dd>` : ''}
${r.consent_at ? `<dt>Persetujuan data</dt><dd>${esc(fmtDate(r.consent_at))}</dd>` : ''}
</dl></div></div>
<div class="card"><h2>Riwayat</h2><div class="tablewrap"><table><thead><tr><th>Waktu</th><th>Aksi</th><th>Oleh</th><th>Detail</th></tr></thead><tbody>
${history.map((h) => {
    let d = '';
    try {
      const o = JSON.parse(h.detail_json || 'null');
      if (o && o.perubahan) d = Object.entries(o.perubahan).map(([k, v]) => `${k}: ${F.displayValue(v.dari) || '—'} → ${F.displayValue(v.ke) || '—'}`).join('; ');
      else if (o && o.reason) d = o.reason;
      else if (o && o.record_number) d = o.record_number + (o.atas_nama ? ` (atas nama ${o.atas_nama})` : '');
    } catch { d = ''; }
    return `<tr><td class="small">${esc(fmtDate(h.created_at))}</td><td>${esc(LABEL[h.action] || h.action)}</td><td>${esc(h.name || (h.user_id ? '' : 'Pengunjung'))}</td><td class="small">${esc(d)}</td></tr>`;
  }).join('')}</tbody></table></div></div>`);
  });

  app.post('/records/:id/process', (c) => {
    need(c, 'operator');
    const r = recordOr404(c.params.id);
    needUse(c, F.getForm(r.form_id));
    attempt(c, `/records/${r.id}`, () => {
      const n = F.processRecord(r.id, c.user.id, (c.body.get('note') || '').trim(), c.ip);
      c.redirect(`/records/${r.id}`, n ? `Diproses. Nomor resmi: ${n}` : 'Diproses dan diajukan ke penyetuju.');
    });
  });
  app.post('/records/:id/reject', (c) => {
    need(c, 'operator');
    const r = recordOr404(c.params.id);
    needUse(c, F.getForm(r.form_id));
    attempt(c, `/records/${r.id}`, () => {
      F.rejectRecord(r.id, c.user.id, c.body.get('reason'), c.ip);
      c.redirect('/inbox', `Isian ${r.reg_code} ditolak.`);
    });
  });
  app.post('/records/:id/void', (c) => {
    need(c, 'operator');
    const r = recordOr404(c.params.id);
    needUse(c, F.getForm(r.form_id));
    attempt(c, `/records/${r.id}`, () => {
      F.voidRecord(r.id, c.user.id, c.body.get('reason'), c.ip);
      c.redirect(`/records/${r.id}`, `Data ${r.record_number} dibatalkan. Nomor tetap tercatat.`);
    });
  });
  app.post('/records/:id/delete', (c) => {
    needOwner(c);
    const r = recordOr404(c.params.id);
    attempt(c, `/records/${r.id}`, () => {
      F.deleteRecord(r.id, c.user.id, c.body.get('reason'), c.ip);
      c.redirect('/sampah', `Data ${r.record_number || r.reg_code || '#' + r.id} dihapus. Bisa dipulihkan dari halaman ini.`);
    });
  });
  app.get('/sampah', (c) => {
    needOwner(c);
    const rows = F.listTrash();
    page(c, 'Data Terhapus', 'sampah', `<p class="muted">Data yang dihapus admin utama. Nomor resminya tidak dipakai ulang.
<b>Pulihkan</b> mengembalikan data ke daftar seperti semula.</p>
${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Nomor</th><th>Form</th><th>Status saat dihapus</th><th>Dihapus</th><th>Alasan</th><th></th></tr></thead><tbody>
${rows.map((t) => `<tr><td class="mono"><b>${esc(t.record.record_number || t.record.reg_code || '#' + t.record_id)}</b></td><td>${esc(t.form_title || '(form sudah tidak ada)')}</td>
<td>${ui.badge(t.record.status)}</td><td class="small">${esc(fmtDate(t.deleted_at))}<br>oleh ${esc(t.deleted_by_name || '')}</td><td class="small">${esc(t.reason)}</td>
<td class="keep"><form method="post" action="/sampah/${t.id}/pulihkan" data-confirm="Pulihkan data ini ke daftar?"><button class="btn sm" type="submit">Pulihkan</button></form></td></tr>`).join('')}
</tbody></table></div>` : '<div class="card empty">Tidak ada data terhapus.</div>'}`);
  });
  app.post('/sampah/:id/pulihkan', (c) => {
    needOwner(c);
    attempt(c, '/sampah', () => {
      const id = F.restoreRecord(c.params.id, c.user.id, c.ip);
      c.redirect(`/records/${id}`, 'Data dipulihkan.');
    });
  });
  app.get('/records/:id/edit', (c) => {
    need(c, 'operator');
    const r = recordOr404(c.params.id);
    needUse(c, F.getForm(r.form_id));
    if (!['baru', 'menunggu', 'tercatat'].includes(r.status)) throw new HttpError(400, 'Data ini tidak bisa diubah.');
    inputPage(c, F.getForm(r.form_id), r.answers, {}, null, r.id);
  });
  app.post('/records/:id/edit', (c) => {
    need(c, 'operator');
    const r = recordOr404(c.params.id);
    const f = F.getForm(r.form_id);
    needUse(c, f);
    const raw = F.answersFromBody(f, c.body);
    try {
      const n = F.editRecord(r.id, raw, c.user.id, c.ip);
      c.redirect(`/records/${r.id}`, n ? `${n} isian diubah. Perubahan tercatat di riwayat.` : 'Tidak ada perubahan.');
    } catch (e) {
      if (!(e instanceof F.FormError)) throw e;
      inputPage(c, f, raw, e.details && !e.details.list ? e.details : {}, e.message, r.id);
    }
  });
  app.get('/records/:id/print', (c) => {
    const r = recordOr404(c.params.id);
    needSee(c, r, F.getForm(r.form_id));
    c.html(slip(r, F.getForm(r.form_id, { includeArchived: true }), db.getSettings(), `/records/${r.id}`,
      auth.can(c.user, 'admin') ? `/forms/${r.form_id}/teks-cetak` : null));
  });

  // ------------------------------------------------------------------ rekap
  app.get('/rekap', (c) => {
    needReports(c);
    const m = /^\d{4}-\d{2}$/.test(c.query.get('bulan') || '') ? c.query.get('bulan') : thisMonth();
    const r = F.rekap(m);
    const tot = r.perForm.reduce((a, x) => ({ tercatat: a.tercatat + (x.tercatat || 0), publik: a.publik + (x.publik || 0), batal: a.batal + (x.batal || 0) }), { tercatat: 0, publik: 0, batal: 0 });
    const last = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
    const ser = R.series(null, `${m}-01`, `${m}-${String(last).padStart(2, '0')}`);
    page(c, `Rekap ${fmtMonth(m)}`, 'rekap', `
<form class="filters noprint" method="get" action="/rekap"><div><label class="small">Bulan</label><input type="month" name="bulan" value="${m}"></div>
<button class="btn" type="submit">Tampilkan</button><a class="btn" href="/rekap/export?bulan=${m}">Export Excel</a><button class="btn" type="button" data-print>Cetak</button></form>
<div class="grid g3 kpis"><div class="stat k-good"><span class="stat-l">Tercatat</span><b>${C.fmtN(tot.tercatat)}</b></div><div class="stat"><span class="stat-l">Masuk lewat form publik</span><b>${C.fmtN(tot.publik)}</b></div><div class="stat"><span class="stat-l">Dibatalkan</span><b>${C.fmtN(tot.batal)}</b></div></div>
<div class="card"><div class="card-h"><h2>Data masuk per hari</h2><span class="muted small">${esc(fmtMonth(m))}</span></div>
${C.columns(ser.points, { title: `Data masuk per hari, ${fmtMonth(m)}` })}${C.tableView(['Tanggal', 'Data masuk'], ser.points.map((p) => [p.label, p.v]))}</div>
<div class="card"><h2>Per form</h2><div class="tablewrap"><table><thead><tr><th>Form</th><th class="num">Tercatat</th><th class="num">Menunggu</th><th class="num">Ditolak</th><th class="num">Batal</th><th class="num">Total masuk</th><th></th></tr></thead><tbody>
${r.perForm.map((x) => `<tr><td>${esc(x.title)}</td><td class="num"><b>${x.tercatat || 0}</b></td><td class="num">${(x.baru || 0) + (x.menunggu || 0)}</td><td class="num">${x.ditolak || 0}</td><td class="num">${x.batal || 0}</td><td class="num">${x.total}</td><td class="noprint"><a class="small" href="/forms/${x.id}/laporan?dari=${m}-01&amp;sampai=${m}-${String(last).padStart(2, '0')}">Laporan ›</a></td></tr>`).join('')}
</tbody></table></div></div>
<div class="grid g2">
<div class="card"><h2>Per form (grafik)</h2>${C.hbars(r.perForm.map((x) => ({ label: x.title, v: x.total })), { unit: 'data', empty: 'Tidak ada data.' })}</div>
<div class="card"><h2>Per petugas</h2>${C.hbars(r.perUser.map((u) => ({ label: u.name, v: u.input + u.diproses })), { unit: 'data', empty: 'Tidak ada data.' })}
${C.tableView(['Petugas', 'Input', 'Proses publik'], r.perUser.map((u) => [u.name, u.input, u.diproses]))}</div>
</div>`);
  });
  app.get('/rekap/export', (c) => {
    needReports(c);
    const m = /^\d{4}-\d{2}$/.test(c.query.get('bulan') || '') ? c.query.get('bulan') : thisMonth();
    const r = F.rekap(m);
    const buf = buildXlsx([
      { name: 'Per form', rows: [['Form', 'Tercatat', 'Menunggu', 'Ditolak', 'Batal', 'Total masuk'], ...r.perForm.map((x) => [x.title, x.tercatat || 0, (x.baru || 0) + (x.menunggu || 0), x.ditolak || 0, x.batal || 0, x.total])] },
      { name: 'Per hari', rows: [['Tanggal', 'Jumlah'], ...r.perDay.map((d) => [d.day, d.n])] },
      { name: 'Per petugas', rows: [['Petugas', 'Input', 'Proses publik'], ...r.perUser.map((u) => [u.name, u.input, u.diproses])] },
    ]);
    c.send(200, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { 'Content-Disposition': `attachment; filename="rekap_${m}.xlsx"` });
  });

  // ------------------------------------------------------------------ pengguna
  app.get('/users', (c) => {
    need(c, 'admin');
    const users = db.q('SELECT * FROM users ORDER BY active DESC, name').all();
    const roleSel = (name, cur) => `<select name="${name}">${Object.entries(auth.ROLE_LABEL).map(([k, l]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    page(c, 'Pengguna', 'users', `
<div class="card"><h2>Tambah pengguna</h2><form method="post" action="/users">
<div class="row"><div class="field"><label>Nama</label><input type="text" name="name" required></div>
<div class="field"><label>Username</label><input type="text" name="username" required></div>
<div class="field"><label>Password awal</label><input type="text" name="password" required></div>
<div class="field"><label>Peran</label>${roleSel('role', 'operator')}</div></div>
<p class="small muted">Admin: semua pengaturan. Operator: hanya mengisi &amp; memproses form yang dibagikan ke dia. Viewer: lihat data, laporan &amp; export.
<b>Admin utama</b> (satu orang) satu-satunya yang bisa menghapus data.</p>
<button class="btn pri" type="submit">Tambah</button></form></div>
<div class="tablewrap"><table><thead><tr><th>Nama</th><th>Username</th><th>Peran</th><th>Login terakhir</th><th>Aksi</th></tr></thead><tbody>
${users.map((u) => `<tr${u.active ? '' : ' class="void"'}><td>${esc(u.name)}</td><td class="mono">${esc(u.username)}</td><td>${esc(auth.ROLE_LABEL[u.role])}${u.is_owner ? ' <span class="badge b-tercatat">Admin utama</span>' : ''}
${c.user.is_owner && !u.is_owner && u.role === 'admin' && u.active ? `<form method="post" action="/users/${u.id}/owner" data-confirm="Serahkan peran admin utama ke ${esc(u.name)}? Anda tetap admin, tetapi tidak bisa lagi menghapus data."><button class="btn sm ghost" type="submit">Jadikan admin utama</button></form>` : ''}</td>
<td class="small">${esc(fmtDate(u.last_login_at)) || '—'}</td><td class="keep">${u.id === c.user.id ? '<span class="small muted">Anda</span>' : u.is_owner ? '<span class="small muted">Hanya admin utama sendiri yang bisa mengubah akun ini</span>' : `
<form method="post" action="/users/${u.id}" class="actions">${roleSel('role', u.role)}
<input type="text" name="password" placeholder="Password baru (opsional)" style="width:170px">
<label class="small" style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="checkbox" name="active" value="1"${u.active ? ' checked' : ''}> aktif</label>
<button class="btn sm" type="submit">Simpan</button></form>`}</td></tr>`).join('')}</tbody></table></div>`);
  });
  app.post('/users', (c) => {
    need(c, 'admin');
    const b = c.body;
    const name = (b.get('name') || '').trim();
    const username = (b.get('username') || '').trim();
    const role = auth.ROLE_LABEL[b.get('role')] ? b.get('role') : 'operator';
    const err = !name ? 'Nama wajib diisi.' : auth.validateUsername(username) || auth.validatePassword(b.get('password'))
      || (db.q('SELECT 1 FROM users WHERE username = ?').get(username) ? 'Username sudah dipakai.' : null);
    if (err) return c.redirect('/users', err, 'err');
    const id = db.q('INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(username, name, auth.hashPassword(b.get('password')), role, new Date().toISOString().slice(0, 19).replace('T', ' ')).id;
    db.audit(c.user.id, 'user.create', 'user', id, { username, role }, c.ip);
    c.redirect('/users', `Pengguna ${username} ditambahkan.`);
  });
  app.post('/users/:id', (c) => {
    need(c, 'admin');
    const u = db.q('SELECT * FROM users WHERE id = ?').get(Number(c.params.id));
    if (!u) throw new HttpError(404, 'Pengguna tidak ditemukan.');
    if (u.id === c.user.id) return c.redirect('/users', 'Ubah akun sendiri lewat Akun Saya.', 'err');
    if (u.is_owner) return c.redirect('/users', 'Akun admin utama tidak bisa diubah admin lain. Serahkan dulu peran admin utama.', 'err');
    const role = auth.ROLE_LABEL[c.body.get('role')] ? c.body.get('role') : u.role;
    const active = c.body.get('active') === '1' ? 1 : 0;
    const pw = (c.body.get('password') || '').trim();
    if (pw) { const e = auth.validatePassword(pw); if (e) return c.redirect('/users', e, 'err'); }
    if (u.role === 'admin' && (role !== 'admin' || !active)) {
      const admins = db.q("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").get().n;
      if (admins <= 1) return c.redirect('/users', 'Minimal harus ada 1 admin aktif.', 'err');
    }
    db.tx(() => {
      db.q('UPDATE users SET role = ?, active = ? WHERE id = ?').run(role, active, u.id);
      if (pw) db.q('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(pw), u.id);
      if (pw || !active || role !== u.role) auth.destroyUserSessions(u.id);
      db.audit(c.user.id, 'user.update', 'user', u.id, { role, active, password_reset: !!pw }, c.ip);
    });
    c.redirect('/users', `Pengguna ${u.username} diperbarui.${pw ? ' Password direset.' : ''}`);
  });

  app.post('/users/:id/owner', (c) => {
    needOwner(c);
    const u = db.q('SELECT * FROM users WHERE id = ?').get(Number(c.params.id));
    if (!u || u.role !== 'admin' || !u.active) return c.redirect('/users', 'Admin utama harus akun admin yang aktif.', 'err');
    db.tx(() => {
      db.q('UPDATE users SET is_owner = 0 WHERE id = ?').run(c.user.id);
      db.q('UPDATE users SET is_owner = 1 WHERE id = ?').run(u.id);
      db.audit(c.user.id, 'user.owner', 'user', u.id, { dari: c.user.username, ke: u.username }, c.ip);
    });
    c.redirect('/users', `${u.name} sekarang admin utama.`);
  });

  app.get('/account', (c) => page(c, 'Akun Saya', 'account', `<div class="card" id="tampilan"><div class="card-h"><h2>Tampilan</h2></div>
<p class="small muted">Pilihan ini hanya untuk akun Anda dan langsung berlaku. Pilih <b>Ikuti kantor</b> untuk memakai tampilan yang diatur admin.</p>
<form method="post" action="/account/theme" data-theme-self>${ui.themePicker('theme', ui.THEMES[c.user.theme] ? c.user.theme : '', { follow: true })}
<noscript><button class="btn pri" type="submit" style="margin-top:12px">Simpan</button></noscript></form></div>
<div class="card" style="max-width:480px"><h2>Ganti password</h2>
<form method="post" action="/account/password">
<div class="field"><label>Password lama</label><input type="password" name="old" required autocomplete="current-password"></div>
<div class="field"><label>Password baru</label><input type="password" name="new1" required autocomplete="new-password"></div>
<div class="field"><label>Ulangi password baru</label><input type="password" name="new2" required autocomplete="new-password"></div>
<button class="btn pri" type="submit">Simpan</button></form></div>`));
  app.post('/account/theme', (c) => {
    const t = c.body.get('theme') || '';
    if (t && !ui.THEMES[t]) return c.redirect('/account#tampilan', 'Tampilan tidak dikenal.', 'err');
    db.q('UPDATE users SET theme = ? WHERE id = ?').run(t || null, c.user.id);
    db.audit(c.user.id, 'user.theme', 'user', c.user.id, { tampilan: t || 'ikuti kantor' }, c.ip);
    c.redirect('/account#tampilan', t ? `Tampilan "${ui.THEMES[t].name}" dipakai untuk akun Anda.` : 'Tampilan mengikuti pengaturan kantor.');
  });
  app.post('/account/password', (c) => {
    const u = db.q('SELECT * FROM users WHERE id = ?').get(c.user.id);
    if (!auth.verifyPassword(c.body.get('old'), u.password_hash)) return c.redirect('/account', 'Password lama salah.', 'err');
    const e = auth.validatePassword(c.body.get('new1')) || (c.body.get('new1') !== c.body.get('new2') ? 'Konfirmasi tidak sama.' : null);
    if (e) return c.redirect('/account', e, 'err');
    db.q('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(c.body.get('new1')), u.id);
    db.audit(u.id, 'user.password', 'user', u.id, null, c.ip);
    c.redirect('/account', 'Password diganti.');
  });

  // ------------------------------------------------------------------ pengaturan
  app.get('/settings', (c) => {
    need(c, 'admin');
    const s = db.getSettings();
    const addrs = net.lanAddresses();
    const host = s.server_host || '';
    page(c, 'Pengaturan', 'settings', `<form method="post" action="/settings">
<div class="card"><h2>Kantor (kop cetak)</h2>
<div class="field"><label>Nama kantor</label><input type="text" name="office_name" value="${esc(s.office_name || '')}" required></div>
<div class="field"><label>Alamat</label><input type="text" name="office_address" value="${esc(s.office_address || '')}"></div>
<div class="field"><label>Logo (PNG/JPG, maks 400 KB)</label><input type="file" id="logo_file" accept="image/png,image/jpeg">
<input type="hidden" name="logo_data_url" id="logo_data_url" value="${esc(s.logo_data_url || '')}">
<img id="logo_prev" class="logo-prev" src="${esc(s.logo_data_url || '')}" alt=""${s.logo_data_url ? '' : ' hidden'}> <button class="btn sm" type="button" id="logo_clear">Hapus logo</button></div></div>
<div class="card"><h2>Alamat server untuk QR</h2>
<p class="small muted">Alamat ini dicetak di poster QR. Pastikan IP komputer ini <b>statis</b> (lihat Panduan), kalau berubah poster lama tidak bisa dipakai.</p>
<div class="field"><select name="server_host">${[['', `Otomatis (${addrs[0] ? addrs[0].address : 'tidak terdeteksi'})`], ...addrs.map((a) => [a.address, `${a.address} — ${a.name}`])]
    .map(([v, l]) => `<option value="${esc(v)}"${host === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}
${host && !addrs.some((a) => a.address === host) ? `<option value="${esc(host)}" selected>${esc(host)} (manual)</option>` : ''}</select></div>
<div class="field"><label>Atau isi manual</label><input type="text" name="server_host_manual" placeholder="mis. 192.168.1.10"></div></div>
<div class="card"><h2>Teks cetak</h2><p class="small muted">Ubah tulisan pada poster QR A4 dan bukti pencatatan (langkah, catatan kaki, tanda tangan, dll.).</p>
<a class="btn" href="/settings/teks-cetak">Atur teks cetak</a></div>
<div class="card"><h2>WiFi tamu (dicetak di poster QR)</h2>
<p class="small muted">Kosongkan kalau tidak ingin mencetak QR WiFi.</p>
<div class="row"><div class="field"><label>Nama WiFi (SSID)</label><input type="text" name="wifi_ssid" value="${esc(s.wifi_ssid || '')}"></div>
<div class="field"><label>Password WiFi</label><input type="text" name="wifi_password" value="${esc(s.wifi_password || '')}"></div>
<div class="field"><label>Keamanan</label><select name="wifi_security">${[['WPA', 'WPA/WPA2'], ['WEP', 'WEP'], ['nopass', 'Tanpa password']].map(([v, l]) => `<option value="${v}"${(s.wifi_security || 'WPA') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div></div>
<div class="card"><h2>Folder backup</h2>
<div class="field"><label>Folder utama</label><input type="text" name="backup_dir" value="${esc(s.backup_dir || '')}" placeholder="${esc(backup.defaultDir())}"></div>
<div class="field"><label>Folder kedua (flashdisk / folder jaringan, disarankan)</label><input type="text" name="backup_dir2" value="${esc(s.backup_dir2 || '')}" placeholder="mis. E:\\SIPA_Backup"></div></div>
<button class="btn pri" type="submit">Simpan pengaturan</button></form>
<div class="card" id="tampilan"><h2>Tampilan aplikasi (bawaan kantor)</h2>
<p class="small muted">Dipakai semua akun yang memilih <b>Ikuti kantor</b>, halaman masuk, dan formulir publik di HP. Tiap akun bisa memilih sendiri di <a href="/account#tampilan">Akun Saya</a>. Hasil cetak selalu tampilan standar.</p>
<form method="post" action="/settings/theme">${ui.themePicker('theme', ui.themeId(ui.officeTheme()))}
<noscript><button class="btn pri" type="submit" style="margin-top:12px">Simpan</button></noscript></form></div>
<div class="card"><h2>Add-on</h2><p class="small muted">Fitur tambahan. Edisi ${esc(addons.EDITION === 'open' ? 'Open (uji coba): semua add-on tersedia' : addons.EDITION)}.</p>
${addons.list().map((a) => `<div class="addon"><div><b>${esc(a.name)}</b> ${a.enabled ? '<span class="badge b-tercatat">Aktif</span>' : '<span class="badge b-batal">Nonaktif</span>'}
<div class="small muted">${esc(a.desc)}</div></div>${a.available ? `<form method="post" action="/settings/addon/${esc(a.key)}"><input type="hidden" name="on" value="${a.enabled ? '0' : '1'}">
<button class="btn sm${a.enabled ? '' : ' pri'}" type="submit">${a.enabled ? 'Matikan' : 'Nyalakan'}</button></form>` : '<span class="small muted">Butuh lisensi</span>'}</div>`).join('')}
<p class="small muted">Mematikan add-on hanya menyembunyikan menunya; data yang sudah ada tetap tersimpan.</p></div>
${isLocal(c.ip) ? `<div class="card"><h2>Update aplikasi</h2><p class="small muted">SIPA ${esc(VERSION)}. Update otomatis ${require('./update').autoEnabled() ? 'aktif' : 'nonaktif'}. Cek dan pasang versi baru (butuh internet di komputer ini).</p>
<a class="btn" href="/update">Cek update</a></div>` : ''}
${isLocal(c.ip) ? `<div class="card"><h2>Server SIPA</h2>
<p>Komputer ini adalah <b>server</b>: database ada di sini dan PC/HP lain mengakses lewat alamat di menu Cara Akses.
Menutup jendela SIPA <b>tidak</b> mematikan server.</p>
<p class="small muted">Matikan server hanya kalau perlu (mis. akan mematikan komputer). Setelah dimatikan, PC lain tidak bisa mengakses
sampai SIPA dibuka lagi dari ikon SIPA di Desktop.</p>
<form method="post" action="/server/stop" data-confirm="Matikan server SIPA? PC lain tidak bisa mengakses sampai SIPA dibuka lagi.">
<button class="btn bad" type="submit">Matikan server</button></form></div>` : ''}`);
  });
  app.post('/settings/theme', (c) => {
    need(c, 'admin');
    const t = c.body.get('theme');
    if (!ui.THEMES[t]) return c.redirect('/settings#tampilan', 'Tampilan tidak dikenal.', 'err');
    db.tx(() => {
      db.setSettings({ app_theme: t });
      db.audit(c.user.id, 'settings.theme', 'settings', null, { tampilan: t }, c.ip);
    });
    c.redirect('/settings#tampilan', `Tampilan kantor: ${ui.THEMES[t].name}.`);
  });
  app.post('/settings/addon/:key', (c) => {
    need(c, 'admin');
    if (!addons.ADDONS[c.params.key]) throw new HttpError(404, 'Add-on tidak dikenal.');
    const on = c.body.get('on') === '1';
    addons.setEnabled(c.params.key, on, c.user.id, c.ip);
    c.redirect('/settings', `Add-on ${addons.ADDONS[c.params.key].name} ${on ? 'dinyalakan' : 'dimatikan'}.`);
  });
  // Hanya admin, hanya dari komputer server itu sendiri
  app.post('/server/stop', (c) => {
    need(c, 'admin');
    if (!isLocal(c.ip)) throw new HttpError(403, 'Server hanya bisa dimatikan dari komputer server.');
    db.audit(c.user.id, 'server.stop', 'server', null, null, c.ip);
    c.html(ui.bare('Server dimatikan', `<div class="card narrow"><h1>Server SIPA dimatikan</h1>
<p>PC dan HP lain tidak bisa mengakses SIPA sekarang.</p>
<p>Untuk menyalakan lagi: buka ikon <b>SIPA</b> di Desktop.</p></div>`));
    setTimeout(() => onShutdown('dimatikan admin'), 300);
  });
  app.post('/settings', (c) => {
    need(c, 'admin');
    const b = c.body;
    const logo = b.get('logo_data_url') || '';
    if (logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo)) return c.redirect('/settings', 'Format logo tidak valid.', 'err');
    const manual = (b.get('server_host_manual') || '').trim();
    if (manual && !/^[a-zA-Z0-9.-]{1,100}$/.test(manual)) return c.redirect('/settings', 'Alamat server tidak valid.', 'err');
    db.setSettings({
      office_name: (b.get('office_name') || '').trim(), office_address: (b.get('office_address') || '').trim(),
      logo_data_url: logo, server_host: manual || b.get('server_host') || '',
      wifi_ssid: (b.get('wifi_ssid') || '').trim(), wifi_password: b.get('wifi_password') || '',
      wifi_security: ['WPA', 'WEP', 'nopass'].includes(b.get('wifi_security')) ? b.get('wifi_security') : 'WPA',
      backup_dir: (b.get('backup_dir') || '').trim(), backup_dir2: (b.get('backup_dir2') || '').trim(),
    });
    db.audit(c.user.id, 'settings.update', 'settings', null, null, c.ip);
    c.redirect('/settings', 'Pengaturan disimpan.');
  });

  // ------------------------------------------------------------------ backup
  app.get('/backup', (c) => {
    need(c, 'admin');
    const s = db.getSettings();
    const { dir, files } = backup.list();
    const kb = (n) => `${Math.max(1, Math.round(n / 1024))} KB`;
    page(c, 'Backup', 'backup', `
${s.last_backup_error ? `<div class="flash warn">Masalah backup terakhir: ${esc(s.last_backup_error)}</div>` : ''}
${!s.backup_dir2 ? '<div class="flash warn">Belum ada folder backup kedua. Kalau hardisk komputer ini rusak, backup ikut hilang. Atur flashdisk / folder jaringan di <a href="/settings">Pengaturan</a>.</div>' : ''}
<div class="card"><h2>Backup otomatis</h2><p>Berjalan sekali sehari selama SIPA menyala. Terakhir: <b>${s.last_backup_at ? esc(fmtDate(s.last_backup_at)) : 'belum pernah'}</b></p>
<p class="small muted">Folder: <span class="mono">${esc(dir)}</span>${s.backup_dir2 ? ` · salinan: <span class="mono">${esc(s.backup_dir2)}</span>` : ''}. Disimpan 30 file terakhir.</p>
<form method="post" action="/backup/now"><button class="btn pri" type="submit">Backup sekarang</button></form></div>
<div class="card"><h2>Daftar backup</h2>${files.length ? `<div class="tablewrap"><table><thead><tr><th>File</th><th>Ukuran</th><th></th></tr></thead><tbody>
${files.map((f) => `<tr><td class="mono small">${esc(f.name)}</td><td>${kb(f.size)}</td><td class="actions"><a class="btn sm" href="/backup/download/${esc(f.name)}">Unduh</a>
<form method="post" action="/backup/restore" data-confirm="Kembalikan data ke backup ${esc(f.name)}? Data sekarang dibackup dulu secara otomatis. Semua pengguna perlu login ulang."><input type="hidden" name="name" value="${esc(f.name)}"><button class="btn sm bad" type="submit">Restore</button></form></td></tr>`).join('')}
</tbody></table></div>` : '<p class="muted">Belum ada file backup.</p>'}</div>`);
  });
  app.post('/backup/now', (c) => {
    need(c, 'admin');
    const r = backup.backupNow('manual');
    db.audit(c.user.id, 'backup.create', 'backup', null, { file: r.name }, c.ip);
    c.redirect('/backup', r.errors.length ? `Backup dibuat, tapi gagal menyalin ke folder kedua: ${r.errors.join('; ')}` : `Backup dibuat: ${r.name}`, r.errors.length ? 'warn' : 'ok');
  });
  app.get('/backup/download/:name', (c) => {
    need(c, 'admin');
    const p = backup.pathOf(c.params.name);
    if (!p) throw new HttpError(404, 'File tidak ditemukan.');
    c.send(200, fs.readFileSync(p), 'application/octet-stream', { 'Content-Disposition': `attachment; filename="${c.params.name}"` });
  });
  app.post('/backup/restore', (c) => {
    need(c, 'admin');
    const name = c.body.get('name');
    const userId = c.user.id;
    let safety;
    try { safety = backup.restore(name); } catch (e) { return c.redirect('/backup', e.message, 'err'); }
    log(`Restore dari ${name} oleh user ${userId}`);
    db.audit(null, 'backup.restore', 'backup', null, { from: name, safety, by_user_id: userId }, c.ip);
    db.q('DELETE FROM sessions').run();
    c.setCookie(COOKIE, '', { maxAge: 0 });
    c.redirect('/login', `Data dikembalikan ke ${name}. Data sebelum restore disimpan sebagai ${safety}. Silakan login.`);
  });

  // ------------------------------------------------------------------ log aktivitas
  app.get('/audit', (c) => {
    need(c, 'admin');
    const p = Math.max(1, Number(c.query.get('page')) || 1);
    const total = db.q('SELECT COUNT(*) AS n FROM audit_log').get().n;
    const rows = db.q(`SELECT a.*, u.name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 100 OFFSET ?`).all((p - 1) * 100);
    page(c, 'Log Aktivitas', 'audit', `<div class="tablewrap"><table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Objek</th><th>IP</th><th>Detail</th></tr></thead><tbody>
${rows.map((r) => `<tr><td class="small">${esc(fmtDate(r.created_at))}</td><td>${esc(r.name || (r.user_id ? '#' + r.user_id : 'Publik/Sistem'))}</td><td class="mono small">${esc(r.action)}</td>
<td class="small">${r.entity === 'record' && r.entity_id ? `<a href="/records/${r.entity_id}">data #${r.entity_id}</a>` : esc(r.entity + (r.entity_id ? ' #' + r.entity_id : ''))}</td>
<td class="small mono">${esc(r.ip || '')}</td><td class="small" style="max-width:340px;word-break:break-word">${esc((r.detail_json || '').slice(0, 300))}</td></tr>`).join('')}
</tbody></table></div>${ui.pager('/audit', p, Math.max(1, Math.ceil(total / 100)))}`);
  });

  // ------------------------------------------------------------------ cara akses
  app.get('/akses', async (c) => {
    const addrs = net.lanAddresses();
    const main = net.serverHost();
    const staffQr = await qrSvg(net.staffUrl(main));
    const pubQr = await qrSvg(net.publicUrl(main));
    page(c, 'Cara Akses', 'akses', `
<div class="grid g2">
<div class="card"><h2>Untuk petugas (PC B, C, D)</h2><p>Buka browser (Chrome/Edge), ketik:</p>
<div class="urlbox"><span style="flex:1">${esc(net.staffUrl(main))}</span><button class="btn sm noprint" type="button" data-copy="${esc(net.staffUrl(main))}">Salin</button></div>
<p class="small muted" style="margin-top:8px">Atau pakai nama komputer: <span class="mono">http://${esc(net.hostname())}:${net.PORT_STAFF}</span> (tidak selalu jalan, IP lebih andal).</p>
<div class="qr" style="margin-top:10px">${staffQr}</div><p class="small muted">Scan dari HP petugas (harus satu WiFi).</p></div>
<div class="card"><h2>Untuk pengunjung (form publik)</h2><p>Daftar semua form publik:</p>
<div class="urlbox"><span style="flex:1">${esc(net.publicUrl(main))}</span><button class="btn sm noprint" type="button" data-copy="${esc(net.publicUrl(main))}">Salin</button></div>
<div class="qr" style="margin-top:10px">${pubQr}</div>
<p class="small muted">Untuk poster per form lengkap dengan QR WiFi: buka form → <b>Cetak QR A4</b>.</p></div></div>
<div class="card"><h2>Alamat yang terdeteksi di komputer ini</h2>
${addrs.length ? `<table><thead><tr><th>Jaringan</th><th>Petugas</th><th>Publik</th></tr></thead><tbody>${addrs.map((a) => `<tr><td>${esc(a.name)}</td><td class="mono">${esc(net.staffUrl(a.address))}</td><td class="mono">${esc(net.publicUrl(a.address))}</td></tr>`).join('')}</tbody></table>`
    : '<div class="flash warn">Komputer ini belum terhubung ke jaringan. Sambungkan ke WiFi/LAN kantor.</div>'}
<p class="small muted" style="margin-top:10px">Kalau ada lebih dari satu, pakai yang satu jaringan dengan PC lain (biasanya 192.168.x.x). Pilih alamat tetap di <a href="/settings">Pengaturan</a>.</p></div>
<div class="card"><h2>Tidak bisa dibuka dari PC lain?</h2><ol>
<li>Pastikan komputer server (PC ini) <b>menyala</b> dan jendela SIPA tidak ditutup.</li>
<li>Pastikan PC lain tersambung ke <b>WiFi/switch yang sama</b>.</li>
<li>Windows Firewall: jalankan ulang <b>SIPA.exe</b> yang pertama diunduh, lalu pilih <b>Ya</b> saat diminta izin.</li>
<li>Beberapa router memblokir antar-perangkat (<i>AP isolation / client isolation</i>). Matikan di pengaturan router atau pakai kabel LAN.</li>
<li>Alamat berubah? Atur <b>IP statis</b> untuk komputer ini (lihat <a href="/panduan#ip">Panduan</a>).</li></ol></div>
<p class="noprint"><button class="btn" type="button" data-print>Cetak halaman ini</button></p>`);
  });

  // ------------------------------------------------------------------ panduan
  app.get('/panduan', (c) => page(c, 'Panduan', 'panduan', `<div class="card guide">
<h2>Mulai cepat</h2><ol>
<li><b>Buat form</b>: Form &amp; Layanan → Buat form → pilih template → sesuaikan → Simpan.</li>
<li><b>Tambah petugas</b>: Pengguna → isi nama, username, password awal, peran.</li>
<li><b>Bagikan alamat</b>: Cara Akses → ketik alamat petugas di browser PC lain.</li>
<li><b>Catat data</b>: Beranda → tombol <i>+ nama form</i>. Nomor resmi keluar otomatis saat disimpan.</li></ol>
<h2>Penomoran</h2><ul>
<li>Nomor dibuat saat data disimpan dan <b>tidak pernah dobel</b>, walau beberapa petugas menyimpan bersamaan.</li>
<li>Format bisa diatur per form, mis. <span class="mono">{KODE}/{NO}/{ROMAWI}/{THN}</span> → <span class="mono">SKU/0001/XII/2026</span>.</li>
<li>Data salah <b>tidak dihapus</b>, tapi <b>dibatalkan</b> dengan alasan. Nomornya tetap tercatat sehingga urutan tidak bolong.</li>
<li>Salah ketik? Buka data → <b>Ubah isian</b>. Perubahan tercatat di riwayat.</li></ul>
<h2>Form publik &amp; QR</h2><ol>
<li>Saat membuat form, centang <b>Form publik</b>.</li>
<li>Isi nama &amp; password WiFi tamu di <b>Pengaturan</b> agar QR WiFi ikut tercetak.</li>
<li>Buka form → <b>Cetak QR A4</b> → cetak dan tempel di meja layanan.</li>
<li>Pengunjung scan QR, isi, lalu mendapat <b>kode pendaftaran</b> (mis. REG-2026-0001).</li>
<li>Isian masuk <b>Kotak Masuk</b>. Petugas cocokkan kode → <b>Proses</b> (dapat nomor resmi) atau <b>Tolak</b>.</li></ol>
<p class="small muted">Form publik hanya bisa dibuka dari jaringan kantor. Kalau HP pengunjung pakai data seluler, minta matikan data seluler dulu.</p>
<h2>Rekap &amp; export</h2><ul><li><b>Rekap</b>: pilih bulan → Export Excel / Cetak.</li><li>Data per form: buka form → filter → <b>Export Excel</b>.</li><li>Pertanyaan pilihan &amp; skala punya grafik di <b>Ringkasan</b>.</li></ul>
<h2>Peran pengguna</h2><ul><li><b>Admin</b>: semua menu.</li><li><b>Operator</b>: mencatat, memproses, mengubah, membatalkan.</li><li><b>Viewer</b>: melihat, export, cetak.</li></ul>
<h2>Backup</h2><ul>
<li>Backup otomatis sekali sehari selama SIPA menyala, ke folder <span class="mono">${esc(db.getSettings().backup_dir || backup.defaultDir())}</span> (lihat juga menu <b>Backup</b>).</li>
<li><b>Sangat disarankan</b>: isi folder backup kedua (flashdisk/folder jaringan) di Pengaturan.</li>
<li>Restore: Backup → pilih file → <b>Restore</b>. Data saat ini dibackup dulu otomatis.</li></ul>
<h2 id="ip">IP statis (agar alamat tidak berubah)</h2><ol>
<li>Windows Settings → Network &amp; Internet → klik koneksi aktif → <b>IP assignment → Edit</b>.</li>
<li>Ubah ke <b>Manual</b>, nyalakan IPv4, isi IP (mis. 192.168.1.10), Subnet 255.255.255.0, Gateway &amp; DNS = alamat router (mis. 192.168.1.1).</li>
<li>Simpan. Lebih aman: minta admin router membuat <b>DHCP reservation</b> untuk komputer ini.</li></ol>
<p class="small muted">Salah isi IP bisa memutus jaringan komputer ini. Kalau ragu, minta bantuan teknisi.</p>
<h2>Menjalankan SIPA</h2><ul>
<li>SIPA berjalan di jendela hitam bernama <b>SIPA Server</b>. Boleh di-<i>minimize</i>, <b>jangan ditutup</b> selama jam kerja.</li>
<li>SIPA menyala otomatis saat komputer dinyalakan. Kalau tidak, klik ikon <b>SIPA</b> di Desktop.</li>
<li>Update: jalankan file SIPA.exe versi baru. Data tetap aman.</li></ul>
</div>`));

  return app;
}

module.exports = { build };
