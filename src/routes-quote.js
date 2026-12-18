'use strict';
// Add-on Penawaran — halaman: daftar & buat penawaran, detail, cetak; format surat & penanda tangan (admin)
const { HttpError } = require('./http');
const db = require('./db');
const F = require('./forms');
const Q = require('./quotes');
const QP = require('./quote-print');
const addons = require('./addons');
const { can } = require('./auth');
const { esc, fmtDate, today } = require('./util');

const STATUS_BADGE = { terbit: '<span class="badge b-tercatat">Terbit</span>', batal: '<span class="badge b-batal">Batal</span>' };
const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`;

function register(app, { page, need }) {
  const guard = (c, role) => { addons.require('penawaran'); if (role) need(c, role); };
  const tplOr404 = (id) => { const t = Q.getTemplate(id); if (!t) throw new HttpError(404, 'Format penawaran tidak ditemukan.'); return t; };
  const quoteOr404 = (id) => { const r = Q.getQuote(id); if (!r) throw new HttpError(404, 'Penawaran tidak ditemukan.'); return r; };
  const fail = (c, e) => { if (!(e instanceof F.FormError)) throw e; c.flash = { type: 'err', message: e.message }; return e.details || {}; };
  const adminLinks = (c) => (can(c.user, 'admin') ? `<a class="btn" href="/penawaran/format">Format surat</a><a class="btn" href="/penawaran/ttd">Penanda tangan</a>` : '');

  // ================================================================ daftar
  app.get('/penawaran', (c) => {
    guard(c);
    const tpls = Q.listTemplates();
    const f = { template: c.query.get('format') || '', status: c.query.get('status') || '', search: (c.query.get('q') || '').trim() };
    const rows = Q.listQuotes(f);
    const summary = (r) => r.fields.filter((x) => x.type !== 'paragraf').slice(0, 2).map((x) => Q.displayField(x, r.values[x.key])).filter(Boolean).join(' · ');
    const canWrite = can(c.user, 'operator');
    const table = rows.length ? `<div class="tablewrap"><table><thead><tr><th>Nomor</th><th>Tanggal</th><th>Format</th><th>Ringkasan</th><th class="num">Total</th><th>Dibuat</th><th>Status</th></tr></thead><tbody>
${rows.map((r) => `<tr class="${r.status === 'batal' ? 'void' : ''}"><td class="keep"><a href="/penawaran/${r.id}"><b class="mono">${esc(r.number)}</b></a></td>
<td class="small keep">${esc(fmtDate(r.letter_date, false))}</td><td>${esc(r.template_name)}</td><td>${esc(summary(r))}</td>
<td class="num keep">${r.total ? esc(Q.fmtMoney(r.total)) : '<span class="muted">—</span>'}</td><td class="small">${esc(r.created_by_name || '')}</td><td>${STATUS_BADGE[r.status]}</td></tr>`).join('')}
</tbody></table></div>` : `<div class="empty">${f.template || f.status || f.search ? 'Tidak ada penawaran yang cocok.' : 'Belum ada penawaran.'}</div>`;
    page(c, 'Penawaran', 'penawaran', `
<div class="actions" style="margin-bottom:14px">${canWrite && tpls.some((t) => t.is_active) ? '<a class="btn pri" href="/penawaran/baru">+ Buat penawaran</a>' : ''}${adminLinks(c)}</div>
${!tpls.length ? `<div class="flash warn">Belum ada format surat penawaran. ${can(c.user, 'admin') ? 'Mulai dari <a href="/penawaran/ttd">Penanda tangan</a>, lalu <a href="/penawaran/format/baru">buat format</a>.' : 'Minta admin membuat format terlebih dulu.'}</div>` : ''}
<form class="filters noprint" method="get" action="/penawaran">
<div><label class="small">Format</label><select name="format">${opt('', 'Semua format', f.template)}${tpls.map((t) => opt(t.id, t.name, f.template)).join('')}</select></div>
<div><label class="small">Status</label><select name="status">${opt('', 'Semua', f.status)}${opt('terbit', 'Terbit', f.status)}${opt('batal', 'Batal', f.status)}</select></div>
<div><label class="small">Cari</label><input type="text" name="q" value="${esc(f.search)}" placeholder="Nomor, nama klien, ..."></div>
<button class="btn" type="submit">Terapkan</button></form>
<div class="card">${table}</div>`);
  });

  // ================================================================ format surat (admin)
  app.get('/penawaran/format', (c) => {
    guard(c, 'admin');
    const tpls = Q.listTemplates();
    page(c, 'Format surat penawaran', 'penawaran', `<div class="actions" style="margin-bottom:14px"><a class="btn pri" href="/penawaran/format/baru">+ Format baru</a>
<a class="btn" href="/penawaran/ttd">Penanda tangan</a><a class="btn" href="/penawaran">Kembali ke daftar</a></div>
<div class="card">${tpls.length ? `<div class="tablewrap"><table><thead><tr><th>Nama format</th><th>Nomor berikutnya</th><th>Kop</th><th class="num">Terbit</th><th>Status</th><th></th></tr></thead><tbody>
${tpls.map((t) => `<tr><td><a href="/penawaran/format/${t.id}"><b>${esc(t.name)}</b></a>${t.items_enabled ? ' <span class="badge b-int">tabel harga</span>' : ''}</td>
<td class="mono small">${esc(Q.nextNumberPreview(Q.getTemplate(t.id)))}</td><td class="small">${esc(Q.KOP_MODES[t.kop_mode])}</td><td class="num">${t.n_terbit}</td>
<td>${t.is_active ? '<span class="badge b-tercatat">Aktif</span>' : '<span class="badge b-batal">Nonaktif</span>'}</td>
<td class="actions"><a class="btn sm" href="/penawaran/format/${t.id}">Ubah</a><a class="btn sm" href="/penawaran/format/${t.id}/contoh">Contoh cetak</a>
<form method="post" action="/penawaran/format/${t.id}/toggle"><button class="btn sm" type="submit">${t.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button></form></td></tr>`).join('')}
</tbody></table></div>` : '<div class="empty">Belum ada format. Klik <b>+ Format baru</b>.</div>'}</div>`);
  });

  const DEFAULT_BODY = [
    '>> {{kota}}, {{tanggal}}',
    '',
    'Nomor\t: {{nomor}}',
    'Lampiran\t: -',
    'Perihal\t: **Penawaran Harga {{perihal}}**',
    '',
    'Kepada Yth.',
    '**{{nama_klien}}**',
    '{{alamat_klien}}',
    '',
    'Dengan hormat,',
    'Bersama surat ini kami mengajukan penawaran harga dengan rincian sebagai berikut:',
    '{{tabel_item}}',
    'Terbilang: **{{terbilang}}**',
  ].join('\n');
  const DEFAULT_CLOSING = 'Penawaran ini berlaku selama {{masa_berlaku}} sejak tanggal surat.\nDemikian surat penawaran ini kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.';
  const DEFAULT_FIELDS = [
    { key: 'kota', label: 'Kota', type: 'teks', required: true, default: '' },
    { key: 'perihal', label: 'Perihal', type: 'teks', required: true, default: '' },
    { key: 'nama_klien', label: 'Nama klien / instansi', type: 'teks', required: true, default: '' },
    { key: 'alamat_klien', label: 'Alamat klien', type: 'paragraf', required: false, default: '' },
    { key: 'masa_berlaku', label: 'Masa berlaku', type: 'teks', required: false, default: '30 hari' },
  ];

  function tplFromBody(b) {
    const all = (k) => b.getAll(k);
    const labels = all('f_label');
    return {
      name: b.get('name'), number_code: b.get('number_code'), number_format: b.get('number_format'), number_reset: b.get('number_reset'),
      number_pad: b.get('number_pad'), kop_mode: b.get('kop_mode'), kop_text: b.get('kop_text'),
      kop_logo: b.get('kop_logo'), kop_logo_clear: b.get('kop_logo_clear') === '1',
      kop_image: b.get('kop_image'), kop_image_clear: b.get('kop_image_clear') === '1',
      body: b.get('body'), closing: b.get('closing'), footer: b.get('footer'),
      items_enabled: b.get('items_enabled') === '1', tax_percent: b.get('tax_percent'),
      fields: labels.map((l, i) => ({ label: l, key: all('f_key')[i], type: all('f_type')[i], required: all('f_req')[i] === '1', default: all('f_default')[i] })),
      signers: all('signers'),
    };
  }

  function fieldRow(f = {}) {
    return `<tr><td><input type="text" name="f_label" value="${esc(f.label || '')}" placeholder="mis. Nama klien" maxlength="80"></td>
<td><input type="text" name="f_key" value="${esc(f.key || '')}" placeholder="otomatis" maxlength="40" class="mono"></td>
<td><select name="f_type">${Object.entries(Q.FIELD_TYPES).map(([k, l]) => opt(k, l, f.type || 'teks')).join('')}</select></td>
<td><select name="f_req">${opt('0', 'Tidak', f.required ? '1' : '0')}${opt('1', 'Wajib', f.required ? '1' : '0')}</select></td>
<td><input type="text" name="f_default" value="${esc(f.default || '')}" maxlength="2000"></td>
<td><button class="btn sm bad" type="button" data-del-row title="Hapus baris">×</button></td></tr>`;
  }

  function imgInput(name, label, cur, help) {
    return `<div class="field"><label>${label}</label>${help ? `<div class="help">${help}</div>` : ''}
<input type="file" accept="image/png,image/jpeg" data-dataurl="${name}" data-max="900">
<input type="hidden" name="${name}" id="${name}" value=""><input type="hidden" name="${name}_clear" id="${name}_clear" value="">
<img id="${name}_prev" class="logo-prev" src="${esc(cur || '')}" alt=""${cur ? '' : ' hidden'}> <button class="btn sm" type="button" data-clear-img="${name}">Hapus gambar</button></div>`;
  }

  function templateEditor(c, { t, id = null }) {
    const signers = Q.listSigners();
    const keys = [...Object.keys(Q.BUILTIN), ...(t.fields || []).map((f) => f.key)];
    const chips = (target) => `<div class="chips noprint">${keys.map((k) => `<button type="button" class="chip" data-insert="{{${esc(k)}}}" data-target="${target}" title="${esc(Q.BUILTIN[k] || 'Isian')}">{{${esc(k)}}}</button>`).join('')}</div>`;
    const kopRadio = Object.entries(Q.KOP_MODES).map(([k, l]) => `<label class="radio"><input type="radio" name="kop_mode" value="${k}" data-kopmode${t.kop_mode === k ? ' checked' : ''}> ${esc(l)}</label>`).join('');
    page(c, id ? `Ubah format: ${t.name}` : 'Format penawaran baru', 'penawaran', `
<form method="post" action="${id ? `/penawaran/format/${id}` : '/penawaran/format/baru'}" class="quote-editor">
<div class="card"><h2>1. Nama &amp; nomor surat</h2>
<div class="row"><div class="field"><label for="name">Nama format</label><input id="name" type="text" name="name" value="${esc(t.name || '')}" required maxlength="120" placeholder="mis. Penawaran Harga Barang"></div>
<div class="field"><label for="number_code">Kode</label><input id="number_code" type="text" name="number_code" value="${esc(t.number_code || 'PNW')}" required maxlength="20"></div></div>
<div class="row"><div class="field"><label for="number_format">Format nomor</label><input id="number_format" type="text" name="number_format" value="${esc(t.number_format || '{NO}/{KODE}/{ROMAWI}/{THN}')}" class="mono">
<div class="help">{NO} urutan · {KODE} · {ROMAWI} bulan romawi · {BLN} · {THN} · {TGL} (diambil dari tanggal surat). Contoh: <b class="mono" id="num_preview"></b></div></div>
<div class="field"><label for="number_pad">Digit</label><input id="number_pad" type="number" min="1" max="8" name="number_pad" value="${esc(t.number_pad || 3)}"></div>
<div class="field"><label for="number_reset">Urutan diulang</label><select id="number_reset" name="number_reset">${opt('tahunan', 'Tiap tahun', t.number_reset || 'tahunan')}${opt('bulanan', 'Tiap bulan', t.number_reset)}${opt('tidak', 'Tidak pernah', t.number_reset)}</select></div></div></div>

<div class="card"><h2>2. Kop surat</h2><div class="radios">${kopRadio}</div>
<div class="kop-teks">${imgInput('kop_logo', 'Logo (opsional)', t.kop_logo, 'PNG/JPG, maks. 900 KB.')}
<div class="field"><label for="kop_text">Teks kop</label><div class="help">Baris pertama dicetak besar &amp; tebal. Baris berikutnya: alamat, telepon, email.</div>
<textarea id="kop_text" name="kop_text" rows="4" placeholder="PT CONTOH JAYA&#10;Jl. Merdeka No. 1, Bandung&#10;Telp. (022) 123456 · info@contoh.co.id">${esc(t.kop_text || '')}</textarea></div></div>
<div class="kop-gambar">${imgInput('kop_image', 'Gambar kop penuh', t.kop_image, 'Satu gambar selebar kertas (hasil desain kop), PNG/JPG maks. 900 KB.')}</div>
<p class="small muted kop-kantor">Memakai nama, alamat, dan logo kantor dari <a href="/settings">Pengaturan</a>.</p></div>

<div class="card"><h2>3. Isian yang berganti tiap penawaran</h2>
<p class="small muted">Tulis di isi surat sebagai <b class="mono">{{kode}}</b>. Kode yang belum ada di sini otomatis ditambahkan sebagai teks singkat saat disimpan.</p>
<div class="tablewrap"><table class="rep"><thead><tr><th>Label</th><th>Kode</th><th>Jenis</th><th>Wajib</th><th>Isi bawaan</th><th></th></tr></thead>
<tbody id="qf_rows">${(t.fields || []).map(fieldRow).join('')}</tbody></table></div>
<template id="qf_rows_tpl">${fieldRow()}</template>
<button class="btn sm" type="button" data-add-row="qf_rows">+ Tambah isian</button>
<div class="row" style="margin-top:14px"><div class="field"><label class="check"><input type="checkbox" name="items_enabled" value="1"${t.items_enabled ? ' checked' : ''}> Pakai tabel barang/jasa &amp; harga</label>
<div class="help">Letakkan dengan <b class="mono">{{tabel_item}}</b> di baris sendiri. Kalau tidak ditulis, tabel dicetak setelah isi.</div></div>
<div class="field"><label for="tax_percent">Pajak (%)</label><input id="tax_percent" type="number" step="any" min="0" max="100" name="tax_percent" value="${esc(t.tax_percent ?? 0)}"><div class="help">0 = tanpa pajak. Mis. 11 untuk PPN 11%.</div></div></div></div>

<div class="card"><h2>4. Isi template</h2>
<p class="small muted"><b>**kata**</b> = tebal · tombol <b>Tab</b> = rata kolom (mis. <span class="mono">Perihal⇥: ...</span>) · awali baris dengan <b class="mono">&gt;&gt; </b> = rata kanan, <b class="mono">^^ </b> = rata tengah. Klik kode di bawah untuk menyisipkan.</p>
${chips('body')}<textarea id="body" name="body" rows="16" data-tabs required class="letter-text">${esc(t.body || '')}</textarea></div>

<div class="card"><h2>5. Penutup &amp; bagian bawah surat</h2>
<div class="field"><label for="closing">Penutup (sebelum tanda tangan)</label>${chips('closing')}<textarea id="closing" name="closing" rows="4" data-tabs class="letter-text">${esc(t.closing || '')}</textarea></div>
<div class="field"><label for="footer">Catatan kaki (paling bawah halaman)</label><div class="help">Mis. alamat kantor cabang, nomor rekening, atau syarat singkat. Boleh pakai {{kode}}.</div>
<textarea id="footer" name="footer" rows="2">${esc(t.footer || '')}</textarea></div></div>

<div class="card"><h2>6. Tanda tangan bawaan</h2>
<p class="small muted">Dicentang otomatis saat membuat penawaran (petugas tetap bisa mengubahnya). Posisi mengikuti <b>level</b>:
level terendah di <b>kanan atas</b>, berikutnya <b>kiri atas</b>, lalu kanan bawah, kiri bawah. Jumlah ganjil: yang tertinggi di <b>tengah bawah</b>.</p>
${signers.length ? `<div class="sgchecks">${signers.map((s) => `<label class="check"><input type="checkbox" name="signers" value="${s.id}"${(t.signers || []).includes(s.id) ? ' checked' : ''}>
${esc(s.name)} <span class="muted small">${esc(s.title || '')} · level ${s.level}</span></label>`).join('')}</div>`
    : '<p class="muted">Belum ada penanda tangan. Tambahkan di <a href="/penawaran/ttd">Penanda tangan</a>.</p>'}</div>

<div class="actions"><button class="btn pri" type="submit">Simpan format</button>${id ? `<a class="btn" href="/penawaran/format/${id}/contoh">Contoh cetak</a>` : ''}<a class="btn" href="/penawaran/format">Batal</a></div>
</form>`);
  }

  app.get('/penawaran/format/baru', (c) => {
    guard(c, 'admin');
    templateEditor(c, { t: { kop_mode: 'kantor', items_enabled: 1, tax_percent: 11, body: DEFAULT_BODY, closing: DEFAULT_CLOSING,
      fields: DEFAULT_FIELDS, signers: Q.listSigners().slice(0, 2).map((s) => s.id) } });
  });
  app.post('/penawaran/format/baru', (c) => {
    guard(c, 'admin');
    const input = tplFromBody(c.body);
    try {
      const id = Q.saveTemplate(null, input, c.user, c.ip);
      c.redirect(`/penawaran/format/${id}`, 'Format disimpan. Lihat hasilnya lewat "Contoh cetak".');
    } catch (e) {
      fail(c, e);
      templateEditor(c, { t: { ...input, signers: input.signers.map(Number), fields: input.fields.filter((f) => f.label || f.key) } });
    }
  });
  app.get('/penawaran/format/:id', (c) => {
    guard(c, 'admin');
    const t = tplOr404(c.params.id);
    templateEditor(c, { t, id: t.id });
  });
  app.post('/penawaran/format/:id', (c) => {
    guard(c, 'admin');
    const t = tplOr404(c.params.id);
    const input = tplFromBody(c.body);
    try {
      Q.saveTemplate(t.id, input, c.user, c.ip);
      c.redirect(`/penawaran/format/${t.id}`, 'Format disimpan. Surat yang sudah terbit tidak berubah.');
    } catch (e) {
      fail(c, e);
      templateEditor(c, { t: { ...t, ...input, signers: input.signers.map(Number), fields: input.fields.filter((f) => f.label || f.key) }, id: t.id });
    }
  });
  app.post('/penawaran/format/:id/toggle', (c) => {
    guard(c, 'admin');
    const t = tplOr404(c.params.id);
    Q.setTemplateActive(t.id, !t.is_active, c.user, c.ip);
    c.redirect('/penawaran/format', t.is_active ? 'Format dinonaktifkan.' : 'Format diaktifkan.');
  });
  app.get('/penawaran/format/:id/contoh', (c) => {
    guard(c, 'admin');
    const t = tplOr404(c.params.id);
    c.html(QP.samplePage(t, db.getSettings(), [[`/penawaran/format/${t.id}`, 'Ubah format'], ['/penawaran/format', 'Kembali']]));
  });

  // ================================================================ penanda tangan (admin)
  app.get('/penawaran/ttd', (c) => {
    guard(c, 'admin');
    const list = Q.listSigners({ all: true });
    const users = db.q('SELECT id, name FROM users WHERE active = 1 ORDER BY name').all();
    const userSel = (cur) => `<select name="user_id">${opt('', '— tidak ditautkan —', cur || '')}${users.map((u) => opt(u.id, u.name, cur || '')).join('')}</select>`;
    const active = list.filter((s) => s.active);
    const sigBox = (s) => (s ? `<div class="sigbox"><b>${esc(s.name)}</b><span>${esc(s.title || '')}</span><small>level ${s.level}</small></div>` : '<div></div>');
    const layout = active.length ? Q.signerRows(active).map((r) => (r.center ? `<div class="sigprev mid">${sigBox(r.center)}</div>`
      : !r.left ? `<div class="sigprev one">${sigBox(r.right)}</div>` : `<div class="sigprev">${sigBox(r.left)}${sigBox(r.right)}</div>`)).join('') : '';
    page(c, 'Penanda tangan penawaran', 'penawaran', `<div class="actions" style="margin-bottom:14px"><a class="btn" href="/penawaran/format">Format surat</a><a class="btn" href="/penawaran">Kembali ke daftar</a></div>
<div class="grid g2">
<div class="card"><h2>Tambah penanda tangan</h2>
<form method="post" action="/penawaran/ttd">
<div class="field"><label for="s_name">Nama</label><input id="s_name" type="text" name="name" required maxlength="120"></div>
<div class="row"><div class="field"><label for="s_title">Jabatan</label><input id="s_title" type="text" name="title" maxlength="120" placeholder="mis. Manajer Pemasaran"></div>
<div class="field"><label for="s_level">Level</label><input id="s_level" type="number" name="level" min="1" max="99" value="1" required></div></div>
<div class="field"><label for="s_label">Tulisan di atas tanda tangan</label><input id="s_label" type="text" name="label" maxlength="80" placeholder="mis. Hormat kami, / Mengetahui, / Menyetujui,"></div>
<div class="field"><label>Akun SIPA (opsional)</label>${userSel('')}</div>
${imgInput('sign_image', 'Gambar tanda tangan / cap (opsional)', '', 'PNG transparan lebih rapi. Kosongkan untuk tanda tangan basah.')}
<button class="btn pri" type="submit">Tambah</button></form></div>
<div class="card"><h2>Contoh posisi</h2>
<p class="small muted">Level <b>1 = paling rendah</b> (mis. staf), makin besar makin tinggi (mis. direktur). Urutan: kanan atas → kiri atas → kanan bawah → kiri bawah; jumlah ganjil, yang tertinggi di tengah bawah.</p>
${layout ? `<div class="sigprev-wrap">${layout}</div><p class="small muted">Contoh bila semua penanda tangan aktif dipakai.</p>` : '<p class="muted">Belum ada penanda tangan.</p>'}</div></div>
<div class="card"><h2>Daftar penanda tangan</h2>${list.length ? `<div class="signer-list"><div class="signer-row head"><span>Nama</span><span>Jabatan</span><span>Level</span><span>Tulisan di atas ttd</span><span>Akun SIPA</span><span>Gambar ttd</span><span>Status</span><span></span></div>
${list.map((s) => `<form method="post" action="/penawaran/ttd/${s.id}" class="signer-row${s.active ? '' : ' off'}">
<input type="text" name="name" value="${esc(s.name)}" required maxlength="120" aria-label="Nama">
<input type="text" name="title" value="${esc(s.title || '')}" maxlength="120" aria-label="Jabatan" placeholder="Jabatan">
<input type="number" name="level" value="${s.level}" min="1" max="99" required aria-label="Level">
<input type="text" name="label" value="${esc(s.label || '')}" maxlength="80" aria-label="Tulisan" placeholder="Hormat kami,">
${userSel(s.user_id)}
<span class="small">${s.sign_image ? 'ada · <label class="small"><input type="checkbox" name="sign_image_clear" value="1"> hapus</label>' : '<span class="muted">—</span>'}</span>
<select name="active" aria-label="Status">${opt('1', 'Aktif', s.active)}${opt('0', 'Nonaktif', s.active)}</select>
<button class="btn sm" type="submit">Simpan</button></form>`).join('')}</div>` : '<div class="empty">Belum ada penanda tangan.</div>'}</div>`);
  });
  const signerFromBody = (b) => ({ name: b.get('name'), title: b.get('title'), label: b.get('label'), level: b.get('level'),
    user_id: b.get('user_id'), sign_image: b.get('sign_image'), sign_image_clear: b.get('sign_image_clear') === '1',
    active: b.has('active') ? b.get('active') === '1' : undefined });
  app.post('/penawaran/ttd', (c) => {
    guard(c, 'admin');
    try { Q.saveSigner(null, signerFromBody(c.body), c.user, c.ip); } catch (e) { if (e instanceof F.FormError) return c.redirect('/penawaran/ttd', e.message, 'err'); throw e; }
    c.redirect('/penawaran/ttd', 'Penanda tangan ditambahkan.');
  });
  app.post('/penawaran/ttd/:id', (c) => {
    guard(c, 'admin');
    try { Q.saveSigner(Number(c.params.id), signerFromBody(c.body), c.user, c.ip); } catch (e) { if (e instanceof F.FormError) return c.redirect('/penawaran/ttd', e.message, 'err'); throw e; }
    c.redirect('/penawaran/ttd', 'Penanda tangan disimpan.');
  });

  // ================================================================ buat / ubah penawaran
  function quoteFromBody(b, tpl) {
    const all = (k) => b.getAll(k);
    const values = {};
    for (const f of tpl.fields) values[f.key] = b.get(`v_${f.key}`) || '';
    const descs = all('it_desc');
    return {
      letter_date: b.get('letter_date'), values,
      items: descs.map((d, i) => ({ desc: d, qty: all('it_qty')[i], unit: all('it_unit')[i], price: all('it_price')[i] })),
      signers: all('sg').map((id) => ({ id, level: b.get(`sg_level_${id}`), label: b.get(`sg_label_${id}`) })),
    };
  }

  function itemRow(it = {}) {
    return `<tr><td><input type="text" name="it_desc" value="${esc(it.desc || '')}" maxlength="500" placeholder="Nama barang / jasa"></td>
<td><input type="number" name="it_qty" value="${esc(it.qty ?? '')}" step="any" min="0" class="num" data-calc></td>
<td><input type="text" name="it_unit" value="${esc(it.unit || '')}" maxlength="30" placeholder="unit"></td>
<td><input type="number" name="it_price" value="${esc(it.price ?? '')}" step="any" min="0" class="num" data-calc></td>
<td class="num lt"></td><td><button class="btn sm bad" type="button" data-del-row title="Hapus baris">×</button></td></tr>`;
  }

  function fieldInput(f, v, err) {
    const id = `v_${f.key}`;
    const common = `id="${id}" name="${id}"${f.required ? ' required' : ''}`;
    const ctl = f.type === 'paragraf' ? `<textarea ${common} rows="3" maxlength="5000">${esc(v)}</textarea>`
      : f.type === 'tanggal' ? `<input type="date" ${common} value="${esc(v)}">`
      : f.type === 'angka' || f.type === 'uang' ? `<input type="number" step="any" ${common} value="${esc(v)}"${f.type === 'uang' ? ' placeholder="mis. 1500000"' : ''}>`
      : `<input type="text" ${common} value="${esc(v)}" maxlength="500">`;
    return `<div class="field${err ? ' has-err' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label>${ctl}${err ? `<div class="err">${esc(err)}</div>` : ''}</div>`;
  }

  // ctx: { tpl (format/snapshot), values, items, signers (terpilih [{id,level,label}]), letter_date, number, action, errors, title, back }
  function quoteForm(c, x) {
    const t = x.tpl;
    const errs = x.errors || {};
    const all = Q.listSigners();
    const chosen = new Map((x.signers || []).map((s) => [Number(s.id), s]));
    const items = x.items && x.items.length ? x.items : [{}, {}];
    const itemErrs = Object.entries(errs).filter(([k]) => k.startsWith('item_')).map(([, v]) => v);
    page(c, x.title, 'penawaran', `<form method="post" action="${x.action}" class="quote-form">
<div class="card"><div class="card-h"><h2>${esc(t.name)}</h2><span class="muted small">Nomor: <b class="mono">${esc(x.number)}</b></span></div>
<div class="row"><div class="field${errs.letter_date ? ' has-err' : ''}"><label for="letter_date">Tanggal surat</label><input id="letter_date" type="date" name="letter_date" value="${esc(x.letter_date || today())}" required>${errs.letter_date ? `<div class="err">${esc(errs.letter_date)}</div>` : ''}</div></div>
${(t.fields || []).map((f) => fieldInput(f, (x.values || {})[f.key] ?? (x.useDefaults ? f.default : '') ?? '', errs[f.key])).join('')}</div>
${t.items_enabled ? `<div class="card"><h2>Barang / jasa</h2>${itemErrs.length ? `<div class="flash err">${itemErrs.map(esc).join('<br>')}</div>` : ''}
<div class="tablewrap"><table class="rep items-edit" id="qi" data-tax="${esc(t.tax_percent || 0)}"><thead><tr><th>Uraian</th><th style="width:100px">Jumlah</th><th style="width:100px">Satuan</th><th style="width:150px">Harga satuan (Rp)</th><th class="num" style="width:150px">Total</th><th></th></tr></thead>
<tbody id="qi_rows">${items.map(itemRow).join('')}</tbody>
<tfoot>${Number(t.tax_percent) ? `<tr><td colspan="4" class="num">Subtotal</td><td class="num" id="qi_sub"></td><td></td></tr>
<tr><td colspan="4" class="num">Pajak ${esc(Q.fmtNum(t.tax_percent, 2))}%</td><td class="num" id="qi_tax"></td><td></td></tr>` : ''}
<tr><td colspan="4" class="num"><b>Total</b></td><td class="num"><b id="qi_total"></b></td><td></td></tr></tfoot></table></div>
<template id="qi_rows_tpl">${itemRow()}</template><button class="btn sm" type="button" data-add-row="qi_rows">+ Tambah baris</button></div>` : ''}
<div class="card"><h2>Tanda tangan</h2>${errs.signers ? `<div class="flash err">${esc(errs.signers)}</div>` : ''}
<p class="small muted">Centang siapa saja yang menandatangani. Atur <b>level</b>: terendah di kanan atas, berikutnya kiri atas, lalu kanan bawah, kiri bawah; jumlah ganjil, yang tertinggi di tengah bawah.</p>
${all.length ? `<div class="grid g2"><div class="tablewrap"><table class="rep" id="sg_table"><thead><tr><th></th><th>Nama</th><th style="width:80px">Level</th><th>Tulisan di atas ttd</th></tr></thead><tbody>
${all.map((s) => { const ch = chosen.get(s.id); return `<tr><td><input type="checkbox" name="sg" value="${s.id}" id="sg_${s.id}" data-sg${ch ? ' checked' : ''}></td>
<td><label for="sg_${s.id}"><b data-sg-name>${esc(s.name)}</b><br><span class="small muted" data-sg-title>${esc(s.title || '')}</span></label></td>
<td><input type="number" name="sg_level_${s.id}" value="${esc(ch && ch.level != null ? ch.level : s.level)}" min="1" max="99" data-sg-level></td>
<td><input type="text" name="sg_label_${s.id}" value="${esc(ch && ch.label != null ? ch.label : s.label || '')}" maxlength="80"></td></tr>`; }).join('')}</tbody></table></div>
<div><div class="small muted" style="margin-bottom:6px">Posisi di surat:</div><div class="sigprev-wrap" id="sg_preview"></div></div></div>`
    : `<p class="muted">Belum ada penanda tangan.${can(c.user, 'admin') ? ' Tambahkan di <a href="/penawaran/ttd">Penanda tangan</a>.' : ''}</p>`}</div>
<div class="actions"><button class="btn pri" type="submit">${x.submit}</button><a class="btn" href="${x.back}">Batal</a></div></form>`);
  }

  app.get('/penawaran/baru', (c) => {
    guard(c, 'operator');
    const tpls = Q.listTemplates({ activeOnly: true });
    if (tpls.length === 1) return c.redirect(`/penawaran/baru/${tpls[0].id}`);
    page(c, 'Buat penawaran', 'penawaran', tpls.length ? `<p class="muted">Pilih format surat:</p><div class="grid g3">${tpls.map((t) => `<a class="card pick" href="/penawaran/baru/${t.id}"><h2>${esc(t.name)}</h2>
<p class="small muted">Nomor berikutnya: <span class="mono">${esc(Q.nextNumberPreview(Q.getTemplate(t.id)))}</span></p></a>`).join('')}</div>`
      : `<div class="empty">Belum ada format aktif.${can(c.user, 'admin') ? ' <a href="/penawaran/format/baru">Buat format</a>.' : ' Minta admin membuat format.'}</div>`);
  });
  app.get('/penawaran/baru/:tpl', (c) => {
    guard(c, 'operator');
    const t = tplOr404(c.params.tpl);
    if (!t.is_active) throw new HttpError(400, 'Format ini nonaktif.');
    const src = c.query.get('dari') ? Q.getQuote(c.query.get('dari')) : null; // duplikat dari penawaran lain
    const signers = src ? src.signers : Q.listSigners().filter((s) => t.signers.includes(s.id)).map((s) => ({ id: s.id, level: s.level, label: s.label }));
    quoteForm(c, { tpl: t, title: 'Buat penawaran', action: `/penawaran/baru/${t.id}`, number: `${Q.nextNumberPreview(t)} (perkiraan)`,
      values: src && src.template_id === t.id ? src.values : null, useDefaults: !(src && src.template_id === t.id), items: src ? src.items : [], signers,
      submit: 'Terbitkan penawaran', back: '/penawaran' });
  });
  app.post('/penawaran/baru/:tpl', (c) => {
    guard(c, 'operator');
    const t = tplOr404(c.params.tpl);
    const input = quoteFromBody(c.body, t);
    try {
      const r = Q.createQuote(t.id, input, c.user, c.ip);
      c.redirect(`/penawaran/${r.id}`, `Penawaran terbit dengan nomor ${r.number}.`);
    } catch (e) {
      const errors = fail(c, e);
      quoteForm(c, { tpl: t, title: 'Buat penawaran', action: `/penawaran/baru/${t.id}`, number: `${Q.nextNumberPreview(t, input.letter_date)} (perkiraan)`,
        ...input, errors, submit: 'Terbitkan penawaran', back: '/penawaran' });
    }
  });

  app.get('/penawaran/:id', (c) => {
    guard(c);
    const r = quoteOr404(c.params.id);
    const fields = r.snap.fields || [];
    const canWrite = can(c.user, 'operator');
    page(c, `Penawaran ${r.number}`, 'penawaran', `
<div class="actions" style="margin-bottom:14px"><a class="btn pri" href="/penawaran/${r.id}/cetak">Cetak / PDF</a>
${canWrite && r.status === 'terbit' ? `<a class="btn" href="/penawaran/${r.id}/ubah">Ubah isi</a>` : ''}
${canWrite ? `<a class="btn" href="/penawaran/baru/${r.template_id}?dari=${r.id}">Duplikat</a>` : ''}<a class="btn" href="/penawaran">Kembali</a></div>
${r.status === 'batal' ? `<div class="flash err">Dibatalkan oleh ${esc(r.voided_by_name || '')} (${esc(fmtDate(r.voided_at))}): ${esc(r.void_reason)}. Nomor tetap terpakai.</div>` : ''}
<div class="grid g2"><div class="card"><h2>Isian</h2><dl class="kv"><dt>Nomor</dt><dd class="mono"><b>${esc(r.number)}</b></dd><dt>Tanggal surat</dt><dd>${esc(Q.fmtLongDate(r.letter_date))}</dd>
${fields.map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(Q.displayField(f, r.values[f.key])) || '<span class="muted">—</span>'}</dd>`).join('')}</dl></div>
<div class="card"><h2>Keterangan</h2><dl class="kv"><dt>Format</dt><dd>${esc(r.snap.name || r.template_name)}</dd><dt>Status</dt><dd>${STATUS_BADGE[r.status]}</dd>
<dt>Dibuat</dt><dd>${esc(r.created_by_name || '')} · ${esc(fmtDate(r.created_at))}</dd>
${r.updated_at !== r.created_at && r.updated_by_name ? `<dt>Terakhir diubah</dt><dd>${esc(r.updated_by_name)} · ${esc(fmtDate(r.updated_at))}</dd>` : ''}
<dt>Penanda tangan</dt><dd>${r.signers.length ? r.signers.slice().sort((a, b) => a.level - b.level).map((s) => `${esc(s.name)} <span class="muted small">(level ${s.level})</span>`).join('<br>') : '<span class="muted">—</span>'}</dd>
${r.snap.items_enabled ? `<dt>Total</dt><dd><b>${esc(Q.fmtMoney(r.total))}</b><br><span class="small muted">${esc(Q.terbilang(r.total))}</span></dd>` : ''}</dl></div></div>
${r.snap.items_enabled ? `<div class="card"><h2>Barang / jasa</h2>${r.items.length ? `<div class="tablewrap"><table><thead><tr><th>Uraian</th><th class="num">Jumlah</th><th>Satuan</th><th class="num">Harga</th><th class="num">Total</th></tr></thead><tbody>
${r.items.map((it) => `<tr><td>${esc(it.desc)}</td><td class="num">${esc(Q.fmtQty(it.qty))}</td><td>${esc(it.unit || '')}</td><td class="num">${esc(Q.fmtMoney(it.price))}</td><td class="num">${esc(Q.fmtMoney(Math.round(it.qty * it.price)))}</td></tr>`).join('')}
</tbody></table></div>` : '<p class="muted">Tidak ada baris.</p>'}</div>` : ''}
${canWrite && r.status === 'terbit' ? `<div class="card noprint"><h2>Batalkan penawaran</h2><p class="small muted">Nomor tetap terpakai dan surat ditandai DIBATALKAN saat dicetak.</p>
<form method="post" action="/penawaran/${r.id}/batal" class="actions" data-confirm="Batalkan penawaran ${esc(r.number)}?"><input type="text" name="reason" placeholder="Alasan pembatalan" required style="width:320px">
<button class="btn bad" type="submit">Batalkan</button></form></div>` : ''}`);
  });
  app.get('/penawaran/:id/ubah', (c) => {
    guard(c, 'operator');
    const r = quoteOr404(c.params.id);
    if (r.status !== 'terbit') return c.redirect(`/penawaran/${r.id}`, 'Penawaran yang dibatalkan tidak bisa diubah.', 'err');
    quoteForm(c, { tpl: { ...r.snap, fields: r.snap.fields || [] }, title: `Ubah penawaran ${r.number}`, action: `/penawaran/${r.id}/ubah`, number: r.number,
      letter_date: r.letter_date, values: r.values, items: r.items, signers: r.signers, submit: 'Simpan perubahan', back: `/penawaran/${r.id}` });
  });
  app.post('/penawaran/:id/ubah', (c) => {
    guard(c, 'operator');
    const r = quoteOr404(c.params.id);
    const tpl = { ...r.snap, fields: r.snap.fields || [] };
    const input = quoteFromBody(c.body, tpl);
    try {
      Q.editQuote(r.id, input, c.user, c.ip);
      c.redirect(`/penawaran/${r.id}`, 'Perubahan disimpan. Nomor tidak berubah.');
    } catch (e) {
      const errors = fail(c, e);
      quoteForm(c, { tpl, title: `Ubah penawaran ${r.number}`, action: `/penawaran/${r.id}/ubah`, number: r.number, ...input, errors,
        submit: 'Simpan perubahan', back: `/penawaran/${r.id}` });
    }
  });
  app.post('/penawaran/:id/batal', (c) => {
    guard(c, 'operator');
    const r = quoteOr404(c.params.id);
    try { Q.voidQuote(r.id, c.body.get('reason'), c.user, c.ip); } catch (e) { if (e instanceof F.FormError) return c.redirect(`/penawaran/${r.id}`, e.message, 'err'); throw e; }
    c.redirect(`/penawaran/${r.id}`, 'Penawaran dibatalkan.');
  });
  app.get('/penawaran/:id/cetak', (c) => {
    guard(c);
    const r = quoteOr404(c.params.id);
    c.html(QP.quotePage(r, db.getSettings(), [[`/penawaran/${r.id}`, 'Kembali']]));
  });
}

module.exports = { register };
