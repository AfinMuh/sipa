'use strict';
// Persetujuan: form bertipe "butuh persetujuan" -> data berstatus 'menunggu' sampai penyetuju menyetujui
// (baru dapat nomor resmi) atau menolak. Penyetuju bisa mewakilkan (delegasi) ke akun lain untuk rentang tanggal.
const { q, tx, audit } = require('./db');
const F = require('./forms');
const { can } = require('./auth');
const { now, today } = require('./util');

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Delegasi yang berlaku hari ini untuk penerima `toUser` (penyetuju asal masih aktif)
function activeDelegationsTo(toUser, day = today()) {
  return q(`SELECT d.*, u.name AS from_name FROM delegations d JOIN users u ON u.id = d.from_user AND u.active = 1
    WHERE d.to_user = ? AND d.revoked_at IS NULL AND d.start_date <= ? AND d.end_date >= ? ORDER BY d.id`)
    .all(toUser, day, day);
}

// Boleh menyetujui? -> { ok, onBehalf: id penyetuju yang diwakili | null, name }
function canApprove(user, form, day = today()) {
  if (!user || !form) return { ok: false };
  // Form yang tidak lagi butuh persetujuan: sisa data 'menunggu' boleh diselesaikan operator
  if (!form.approval) return { ok: can(user, 'operator'), onBehalf: null };
  if (form.approvers.includes(user.id)) return { ok: true, onBehalf: null };
  const d = activeDelegationsTo(user.id, day)
    .find((x) => form.approvers.includes(x.from_user) && (x.form_id == null || x.form_id === form.id));
  return d ? { ok: true, onBehalf: d.from_user, name: d.from_name } : { ok: false };
}

// Nama penyetuju form (untuk keterangan "menunggu persetujuan dari ...")
function approverNames(form) {
  if (!form.approvers.length) return [];
  return q(`SELECT name FROM users WHERE id IN (${form.approvers.map(() => '?').join(',')}) AND active = 1 ORDER BY name`)
    .all(...form.approvers).map((u) => u.name);
}

const isApprover = (userId) => q('SELECT approvers_json FROM forms WHERE approval = 1').all()
  .some((f) => F.parseIds(f.approvers_json).includes(userId));

// Data 'menunggu' yang boleh disetujui user ini
function pendingFor(user) {
  const forms = q("SELECT DISTINCT form_id FROM records WHERE status = 'menunggu'").all().map((r) => F.getForm(r.form_id));
  const ok = forms.filter((f) => f && canApprove(user, f).ok).map((f) => f.id);
  if (!ok.length) return [];
  return q(`SELECT r.*, f.title AS form_title, u.name AS created_by_name FROM records r JOIN forms f ON f.id = r.form_id
    LEFT JOIN users u ON u.id = COALESCE(r.processed_by, r.created_by)
    WHERE r.status = 'menunggu' AND r.form_id IN (${ok.map(() => '?').join(',')}) ORDER BY r.updated_at, r.id`)
    .all(...ok).map((r) => ({ ...r, answers: JSON.parse(r.answers_json) }));
}
const pendingCount = (user) => pendingFor(user).length;

// Menu "Persetujuan": penyetuju & penerima delegasi; admin juga (kelola delegasi) bila ada form ber-persetujuan
const involved = (user) => isApprover(user.id) || activeDelegationsTo(user.id).length > 0;
const showMenu = (user) => involved(user) || (can(user, 'admin') && !!q('SELECT 1 FROM forms WHERE approval = 1').get());

function decide(id, user, ip, fn) {
  return tx(() => {
    const r = F.getRecord(id);
    F.requireStatus(r, ['menunggu']);
    const form = F.getForm(r.form_id);
    const p = canApprove(user, form);
    if (!p.ok) throw new F.FormError('Anda bukan penyetuju form ini dan tidak sedang menerima delegasi.', null, 'FORBIDDEN');
    return fn(r, form, p);
  });
}

function approve(id, user, note, ip) {
  return decide(id, user, ip, (r, form, p) => {
    const number = F.issueNumber(form);
    const ts = now();
    q(`UPDATE records SET status = 'tercatat', record_number = ?, approval_by = ?, approval_for = ?, approval_at = ?,
        approval_note = ?, updated_at = ? WHERE id = ?`)
      .run(number, user.id, p.onBehalf, ts, String(note || '').trim() || null, ts, r.id);
    audit(user.id, 'record.approve', 'record', r.id, { record_number: number, atas_nama: p.name || null }, ip);
    return number;
  });
}

function reject(id, user, reason, ip) {
  reason = String(reason || '').trim();
  if (!reason) throw new F.FormError('Alasan penolakan wajib diisi.');
  return decide(id, user, ip, (r, form, p) => {
    const ts = now();
    q(`UPDATE records SET status = 'ditolak', reject_reason = ?, approval_by = ?, approval_for = ?, approval_at = ?,
        updated_at = ? WHERE id = ?`).run(reason, user.id, p.onBehalf, ts, ts, r.id);
    audit(user.id, 'record.approval_reject', 'record', r.id, { reason, atas_nama: p.name || null }, ip);
  });
}

// ------------------------------------------------------------------ delegasi
function createDelegation(input, actor, ip) {
  const from = Number(input.from_user) || actor.id;
  const to = Number(input.to_user);
  const formId = input.form_id ? Number(input.form_id) : null;
  const start = String(input.start_date || '');
  const end = String(input.end_date || '');
  const note = String(input.note || '').trim().slice(0, 200) || null;
  if (from !== actor.id && !can(actor, 'admin')) throw new F.FormError('Hanya admin yang bisa membuat delegasi atas nama orang lain.');
  if (!to) throw new F.FormError('Pilih akun yang menerima delegasi.');
  if (to === from) throw new F.FormError('Delegasi harus ke akun lain.');
  if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(to)) throw new F.FormError('Akun penerima tidak aktif.');
  if (!DATE.test(start) || !DATE.test(end)) throw new F.FormError('Isi tanggal mulai dan selesai.');
  if (end < start) throw new F.FormError('Tanggal selesai harus sama atau setelah tanggal mulai.');
  if (end < today()) throw new F.FormError('Tanggal selesai sudah lewat.');
  const forms = q('SELECT id, approvers_json FROM forms WHERE approval = 1').all()
    .filter((f) => F.parseIds(f.approvers_json).includes(from));
  if (!forms.length) throw new F.FormError('Akun ini bukan penyetuju form mana pun, jadi tidak ada yang bisa didelegasikan.');
  if (formId && !forms.some((f) => f.id === formId)) throw new F.FormError('Akun ini bukan penyetuju form yang dipilih.');
  return tx(() => {
    const id = q(`INSERT INTO delegations (from_user, to_user, form_id, start_date, end_date, note, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(from, to, formId, start, end, note, actor.id, now()).id;
    audit(actor.id, 'delegation.create', 'delegation', id, { dari: from, ke: to, form_id: formId, mulai: start, selesai: end }, ip);
    return id;
  });
}

function revokeDelegation(id, actor, ip) {
  const d = q('SELECT * FROM delegations WHERE id = ?').get(Number(id));
  if (!d) throw new F.FormError('Delegasi tidak ditemukan.');
  if (!(can(actor, 'admin') || d.from_user === actor.id || d.created_by === actor.id)) {
    throw new F.FormError('Hanya pemberi delegasi atau admin yang bisa mencabutnya.');
  }
  if (d.revoked_at) return;
  q('UPDATE delegations SET revoked_by = ?, revoked_at = ? WHERE id = ?').run(actor.id, now(), d.id);
  audit(actor.id, 'delegation.revoke', 'delegation', d.id, { dari: d.from_user, ke: d.to_user }, ip);
}

// Admin melihat semua; lainnya hanya yang ia beri / terima
function listDelegations(user) {
  const all = can(user, 'admin');
  return q(`SELECT d.*, a.name AS from_name, b.name AS to_name, f.title AS form_title FROM delegations d
    JOIN users a ON a.id = d.from_user JOIN users b ON b.id = d.to_user LEFT JOIN forms f ON f.id = d.form_id
    WHERE ? = 1 OR d.from_user = ? OR d.to_user = ? ORDER BY d.revoked_at IS NOT NULL, d.end_date DESC, d.id DESC LIMIT 200`)
    .all(all ? 1 : 0, user.id, user.id);
}

function delegationState(d, day = today()) {
  if (d.revoked_at) return 'dicabut';
  if (d.end_date < day) return 'selesai';
  if (d.start_date > day) return 'terjadwal';
  return 'berlaku';
}

module.exports = {
  canApprove, approverNames, isApprover, involved, pendingFor, pendingCount, showMenu, approve, reject,
  createDelegation, revokeDelegation, listDelegations, delegationState, activeDelegationsTo,
};
