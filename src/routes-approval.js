'use strict';
// Halaman Persetujuan: daftar yang menunggu keputusan saya, setujui/tolak, dan delegasi penyetuju
const { HttpError } = require('./http');
const db = require('./db');
const F = require('./forms');
const A = require('./approval');
const { can } = require('./auth');
const { esc, fmtDate, today } = require('./util');
const ui = require('./ui');

const STATE_BADGE = { berlaku: 'b-tercatat', terjadwal: 'b-menunggu', selesai: 'b-ditolak', dicabut: 'b-batal' };
const STATE_LABEL = { berlaku: 'Berlaku', terjadwal: 'Terjadwal', selesai: 'Selesai', dicabut: 'Dicabut' };

function register(app, { page, attempt }) {
  app.get('/persetujuan', (c) => {
    const u = c.user;
    const rows = A.pendingFor(u);
    const dels = A.listDelegations(u);
    const isAdmin = can(u, 'admin');
    const users = db.q('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name').all();
    const approvalForms = db.q('SELECT id, title, approvers_json FROM forms WHERE approval = 1 ORDER BY title').all()
      .map((f) => ({ ...f, approvers: F.parseIds(f.approvers_json) }));
    const myForms = approvalForms.filter((f) => f.approvers.includes(u.id));
    const canDelegate = isAdmin || myForms.length > 0;
    const received = A.activeDelegationsTo(u.id);
    const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;

    const list = rows.length ? `<div class="tablewrap"><table><thead><tr><th>Kode</th><th>Form</th><th>Ringkasan</th><th>Diajukan</th><th>Oleh</th><th></th></tr></thead><tbody>
${rows.map((r) => {
    const f = F.getForm(r.form_id);
    const sum = F.listColumns(f).map((x) => F.displayValue(r.answers[x.field_key])).filter(Boolean).join(' · ');
    return `<tr><td><a href="/records/${r.id}"><b class="mono">${esc(r.reg_code || '#' + r.id)}</b></a></td><td>${esc(r.form_title)}</td>
<td>${esc(sum)}</td><td class="small">${esc(fmtDate(r.updated_at))}</td><td class="small">${esc(r.created_by_name || 'Pengunjung')}</td>
<td><a class="btn sm pri" href="/records/${r.id}">Periksa</a></td></tr>`;
  }).join('')}</tbody></table></div>` : '<div class="empty">Tidak ada data yang menunggu persetujuan Anda.</div>';

    const delForm = canDelegate ? `<details class="card noprint"${dels.length ? '' : ' open'}><summary><b>+ Buat delegasi</b> <span class="muted small">wakilkan persetujuan saat cuti / dinas luar</span></summary>
<form method="post" action="/persetujuan/delegasi" class="delegate-form">
<div class="row">
${isAdmin ? `<div class="field"><label for="d_from">Penyetuju (yang mewakilkan)</label><select id="d_from" name="from_user">${opt(u.id, `${u.name} (saya)`)}${users.filter((x) => x.id !== u.id && approvalForms.some((f) => f.approvers.includes(x.id))).map((x) => opt(x.id, x.name)).join('')}</select></div>` : ''}
<div class="field"><label for="d_to">Diwakilkan ke</label><select id="d_to" name="to_user" required><option value="">— Pilih akun —</option>${users.filter((x) => x.id !== u.id).map((x) => opt(x.id, x.name)).join('')}</select></div>
<div class="field"><label for="d_form">Berlaku untuk</label><select id="d_form" name="form_id">${opt('', 'Semua form yang saya setujui')}${(isAdmin ? approvalForms : myForms).map((f) => opt(f.id, f.title)).join('')}</select></div>
</div><div class="row">
<div class="field"><label for="d_start">Mulai</label><input id="d_start" type="date" name="start_date" value="${today()}" required></div>
<div class="field"><label for="d_end">Selesai</label><input id="d_end" type="date" name="end_date" required></div>
<div class="field"><label for="d_note">Keterangan (opsional)</label><input id="d_note" type="text" name="note" maxlength="200" placeholder="mis. Cuti tahunan"></div>
</div><button class="btn pri" type="submit">Simpan delegasi</button></form></details>` : '';

    const delTable = dels.length ? `<div class="tablewrap"><table><thead><tr><th>Penyetuju</th><th>Diwakilkan ke</th><th>Form</th><th>Periode</th><th>Status</th><th></th></tr></thead><tbody>
${dels.map((d) => {
    const st = A.delegationState(d);
    const mayRevoke = !d.revoked_at && st !== 'selesai' && (isAdmin || d.from_user === u.id || d.created_by === u.id);
    return `<tr><td>${esc(d.from_name)}</td><td>${esc(d.to_name)}</td><td>${esc(d.form_title || 'Semua form')}</td>
<td class="small">${esc(fmtDate(d.start_date, false))} – ${esc(fmtDate(d.end_date, false))}${d.note ? `<br><span class="muted">${esc(d.note)}</span>` : ''}</td>
<td><span class="badge ${STATE_BADGE[st]}">${STATE_LABEL[st]}</span></td>
<td>${mayRevoke ? `<form method="post" action="/persetujuan/delegasi/${d.id}/cabut" data-confirm="Cabut delegasi ini? ${esc(d.to_name)} tidak bisa menyetujui lagi atas nama ${esc(d.from_name)}."><button class="btn sm bad" type="submit">Cabut</button></form>` : ''}</td></tr>`;
  }).join('')}</tbody></table></div>` : '<p class="muted">Belum ada delegasi.</p>';

    page(c, 'Persetujuan', 'approvals', `
${received.length ? `<div class="flash warn">Anda sedang mewakili ${received.map((d) => `<b>${esc(d.from_name)}</b>`).join(', ')} sebagai penyetuju (s.d. ${esc(fmtDate(received[0].end_date, false))}).</div>` : ''}
<div class="card"><div class="card-h"><h2>Menunggu keputusan saya</h2><span class="badge b-menunggu">${rows.length}</span></div>
<p class="small muted">Data dari form yang butuh persetujuan. Nomor resmi diberikan saat disetujui.</p>${list}</div>
<div class="card"><div class="card-h"><h2>Delegasi penyetuju</h2></div>
<p class="small muted">Penyetuju bisa mewakilkan wewenangnya ke akun lain untuk rentang tanggal tertentu. Keputusan tercatat
dengan nama pewakil <b>dan</b> atas nama penyetuju. ${isAdmin ? 'Sebagai admin, Anda bisa membuat atau mencabut delegasi siapa pun.' : ''}</p>
${delForm}${delTable}</div>
${!canDelegate && !rows.length && !received.length ? '<p class="muted small">Anda belum ditunjuk sebagai penyetuju. Admin mengatur penyetuju di <b>Form &amp; Layanan → Ubah form → Persetujuan</b>.</p>' : ''}`);
  });

  app.post('/records/:id/approve', (c) => {
    const id = Number(c.params.id);
    attempt(c, `/records/${id}`, () => {
      const n = A.approve(id, c.user, c.body.get('note'), c.ip);
      c.redirect(`/records/${id}`, `Disetujui. Nomor resmi: ${n}`);
    });
  });
  app.post('/records/:id/approval-reject', (c) => {
    const id = Number(c.params.id);
    attempt(c, `/records/${id}`, () => {
      A.reject(id, c.user, c.body.get('reason'), c.ip);
      c.redirect('/persetujuan', 'Pengajuan ditolak.');
    });
  });

  app.post('/persetujuan/delegasi', (c) => {
    attempt(c, '/persetujuan', () => {
      const b = c.body;
      A.createDelegation({ from_user: b.get('from_user'), to_user: b.get('to_user'), form_id: b.get('form_id'),
        start_date: b.get('start_date'), end_date: b.get('end_date'), note: b.get('note') }, c.user, c.ip);
      c.redirect('/persetujuan', 'Delegasi disimpan.');
    });
  });
  app.post('/persetujuan/delegasi/:id/cabut', (c) => {
    attempt(c, '/persetujuan', () => {
      A.revokeDelegation(c.params.id, c.user, c.ip);
      c.redirect('/persetujuan', 'Delegasi dicabut.');
    });
  });
}

// Kotak keputusan di halaman detail data
function decisionBox(r, form, user) {
  if (r.status !== 'menunggu') return '';
  const p = A.canApprove(user, form);
  const names = A.approverNames(form);
  if (!p.ok) {
    return `<div class="card note-warn"><b>Menunggu persetujuan</b><p class="small" style="margin:4px 0 0">Penyetuju: ${esc(names.join(', ') || '—')}. Nomor resmi diberikan setelah disetujui.</p></div>`;
  }
  return `<div class="card decision noprint"><div class="card-h"><h2>Keputusan persetujuan</h2>${p.onBehalf ? `<span class="badge b-menunggu">mewakili ${esc(p.name)}</span>` : ''}</div>
<div class="actions" style="gap:12px;align-items:flex-start">
<form method="post" action="/records/${r.id}/approve" class="actions"><input type="text" name="note" placeholder="Catatan (opsional)" style="width:240px">
<button class="btn ok" type="submit">Setujui &amp; beri nomor</button></form>
<form method="post" action="/records/${r.id}/approval-reject" class="actions" data-confirm="Tolak pengajuan ini?"><input type="text" name="reason" placeholder="Alasan penolakan" required style="width:240px">
<button class="btn bad" type="submit">Tolak</button></form></div></div>`;
}

module.exports = { register, decisionBox, ui };
