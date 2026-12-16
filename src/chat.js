'use strict';
// Domain chat antar petugas: pesan langsung (dm), grup, dan ruang "Semua Petugas" (all).
// Pesan tidak bisa diubah/dihapus (sama seperti data pencatatan). Aksi grup (buat, tambah anggota,
// keluar) dicatat di audit_log; pesan sendiri TIDAK, karena tabel chat_messages sudah menjadi catatannya.
const db = require('./db');
const { now, today, fmtDate } = require('./util');

const ALL_ROOM = 1;
const MAX_BODY = 2000;
const MAX_NAME = 60;
const PAGE = 100;

class ChatError extends Error {}

const activeUsers = () => db.q('SELECT id, name, username, role FROM users WHERE active = 1 ORDER BY name').all();

// Waktu singkat untuk gelembung pesan: "07:30" hari ini, selain itu "16 Des 2026 07:30"
function timeLabel(s) {
  return String(s).slice(0, 10) === today() ? String(s).slice(11, 16) : fmtDate(s);
}

function getRoom(id) {
  return db.q('SELECT * FROM chat_rooms WHERE id = ?').get(Number(id)) || null;
}

function isMember(room, userId) {
  if (!room) return false;
  if (room.kind === 'all') return !!db.q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(userId);
  return !!db.q('SELECT 1 FROM chat_members WHERE room_id = ? AND user_id = ?').get(room.id, userId);
}

function members(room) {
  if (room.kind === 'all') return activeUsers();
  return db.q(`SELECT u.id, u.name, u.username, u.role, u.active FROM chat_members m JOIN users u ON u.id = m.user_id
    WHERE m.room_id = ? ORDER BY u.name`).all(room.id);
}

function title(room, userId) {
  if (room.kind !== 'dm') return room.name;
  const other = db.q(`SELECT u.name FROM chat_members m JOIN users u ON u.id = m.user_id
    WHERE m.room_id = ? AND m.user_id <> ?`).get(room.id, userId);
  return other ? other.name : '(pengguna)';
}

function lastRead(roomId, userId) {
  const r = db.q('SELECT last_read_id FROM chat_members WHERE room_id = ? AND user_id = ?').get(roomId, userId);
  return r ? r.last_read_id : 0;
}

// Ruang yang bisa dilihat pengguna + jumlah belum dibaca + pesan terakhir, terbaru di atas
function roomsFor(userId) {
  const rows = db.q(`SELECT r.* FROM chat_rooms r WHERE r.kind = 'all'
    OR r.id IN (SELECT room_id FROM chat_members WHERE user_id = ?)`).all(userId);
  return rows.map((r) => {
    const last = db.q(`SELECT m.id, m.body, m.created_at, u.name FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? ORDER BY m.id DESC LIMIT 1`).get(r.id);
    const unread = db.q('SELECT COUNT(*) AS n FROM chat_messages WHERE room_id = ? AND id > ? AND user_id <> ?')
      .get(r.id, lastRead(r.id, userId), userId).n;
    return { id: r.id, kind: r.kind, title: title(r, userId), unread, last: last || null, sort: last ? last.id : 0 };
  }).sort((a, b) => b.sort - a.sort || a.id - b.id);
}

function unreadTotal(userId) {
  return roomsFor(userId).reduce((n, r) => n + r.unread, 0);
}

function toMsg(m, userId) {
  return { id: m.id, user: m.name, mine: m.user_id === userId, body: m.body, time: timeLabel(m.created_at), at: m.created_at };
}

// Pesan terbaru (atau sebelum id tertentu untuk "muat sebelumnya"), urut lama -> baru
function messages(room, userId, { before = null } = {}) {
  const rows = before
    ? db.q(`SELECT m.*, u.name FROM chat_messages m JOIN users u ON u.id = m.user_id
        WHERE m.room_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ${PAGE}`).all(room.id, Number(before))
    : db.q(`SELECT m.*, u.name FROM chat_messages m JOIN users u ON u.id = m.user_id
        WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ${PAGE}`).all(room.id);
  return { list: rows.reverse().map((m) => toMsg(m, userId)), more: rows.length === PAGE };
}

function messagesAfter(room, userId, afterId) {
  return db.q(`SELECT m.*, u.name FROM chat_messages m JOIN users u ON u.id = m.user_id
    WHERE m.room_id = ? AND m.id > ? ORDER BY m.id LIMIT 200`).all(room.id, Number(afterId) || 0).map((m) => toMsg(m, userId));
}

// Tandai terbaca sampai id tertentu. Untuk ruang 'all' baris anggota dibuat saat pertama dibaca.
function markRead(room, userId, uptoId) {
  if (!uptoId) return;
  db.q(`INSERT INTO chat_members (room_id, user_id, last_read_id, joined_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(room_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`)
    .run(room.id, userId, Number(uptoId), now());
}

function send(room, userId, text) {
  const body = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!body) throw new ChatError('Pesan masih kosong.');
  if (body.length > MAX_BODY) throw new ChatError(`Pesan terlalu panjang (maks. ${MAX_BODY} huruf). Pecah jadi beberapa pesan.`);
  return db.tx(() => {
    if (!isMember(room, userId)) throw new ChatError('Anda bukan anggota percakapan ini.');
    const at = now();
    const { id } = db.q('INSERT INTO chat_messages (room_id, user_id, body, created_at) VALUES (?, ?, ?, ?)').run(room.id, userId, body, at);
    markRead(room, userId, id);
    const name = db.q('SELECT name FROM users WHERE id = ?').get(userId).name;
    return toMsg({ id, user_id: userId, name, body, created_at: at }, userId);
  });
}

// Pesan langsung: satu ruang per pasangan pengguna, dibuat saat pertama dibutuhkan
function directRoom(userId, otherId, ip) {
  otherId = Number(otherId);
  if (!otherId || otherId === userId) throw new ChatError('Pilih petugas lain untuk diajak chat.');
  if (!db.q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(otherId)) throw new ChatError('Petugas itu tidak ditemukan atau sudah nonaktif.');
  const key = [userId, otherId].sort((a, b) => a - b).join(':');
  return db.tx(() => {
    const found = db.q('SELECT * FROM chat_rooms WHERE dm_key = ?').get(key);
    if (found) return found;
    const at = now();
    const { id } = db.q("INSERT INTO chat_rooms (kind, dm_key, created_by, created_at) VALUES ('dm', ?, ?, ?)").run(key, userId, at);
    for (const u of [userId, otherId]) {
      db.q('INSERT INTO chat_members (room_id, user_id, last_read_id, joined_at) VALUES (?, ?, 0, ?)').run(id, u, at);
    }
    db.audit(userId, 'chat.dm.create', 'chat_room', id, { with: otherId }, ip);
    return getRoom(id);
  });
}

function validIds(ids) {
  const set = new Set();
  for (const v of ids) {
    const n = Number(v);
    if (n && db.q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(n)) set.add(n);
  }
  return [...set];
}

function createGroup(userId, name, memberIds, ip) {
  name = String(name || '').trim();
  if (!name) throw new ChatError('Isi nama grup.');
  if (name.length > MAX_NAME) throw new ChatError(`Nama grup maksimal ${MAX_NAME} huruf.`);
  const ids = validIds([userId, ...memberIds]);
  if (ids.length < 2) throw new ChatError('Pilih minimal 1 anggota lain untuk grup.');
  return db.tx(() => {
    const at = now();
    const { id } = db.q("INSERT INTO chat_rooms (kind, name, created_by, created_at) VALUES ('group', ?, ?, ?)").run(name, userId, at);
    for (const u of ids) db.q('INSERT INTO chat_members (room_id, user_id, last_read_id, joined_at) VALUES (?, ?, 0, ?)').run(id, u, at);
    db.audit(userId, 'chat.group.create', 'chat_room', id, { name, members: ids }, ip);
    return getRoom(id);
  });
}

function addMembers(room, userId, memberIds, ip) {
  if (room.kind !== 'group') throw new ChatError('Anggota hanya bisa ditambah di grup.');
  const ids = validIds(memberIds);
  if (!ids.length) throw new ChatError('Pilih petugas yang akan ditambahkan.');
  return db.tx(() => {
    if (!isMember(room, userId)) throw new ChatError('Anda bukan anggota grup ini.');
    const at = now();
    const added = ids.filter((u) => db.q(`INSERT INTO chat_members (room_id, user_id, last_read_id, joined_at)
      VALUES (?, ?, 0, ?) ON CONFLICT DO NOTHING`).run(room.id, u, at).changes);
    if (added.length) db.audit(userId, 'chat.group.add', 'chat_room', room.id, { added }, ip);
    return added.length;
  });
}

function leave(room, userId, ip) {
  if (room.kind !== 'group') throw new ChatError('Hanya bisa keluar dari grup.');
  db.tx(() => {
    db.q('DELETE FROM chat_members WHERE room_id = ? AND user_id = ?').run(room.id, userId);
    db.audit(userId, 'chat.group.leave', 'chat_room', room.id, null, ip);
  });
}

module.exports = {
  ALL_ROOM, MAX_BODY, ChatError, activeUsers, getRoom, isMember, members, title, roomsFor, unreadTotal,
  messages, messagesAfter, markRead, send, directRoom, createGroup, addMembers, leave,
};
