'use strict';
// Halaman chat antar petugas (port petugas, semua peran yang login). Tidak pernah dipasang di port publik.
// Tanpa JS: kirim = form biasa + reload. Dengan JS (ui.JS): kirim lewat fetch, pesan baru diambil tiap 3 detik.
const { HttpError } = require('./http');
const C = require('./chat');
const { esc } = require('./util');
const { ROLE_LABEL } = require('./auth');

const wantsJson = (c) => !!c.req.headers['x-sipa-fetch'];

function msgHtml(m) {
  return `<div class="msg${m.mine ? ' me' : ''}" data-id="${m.id}"><div class="meta">${esc(m.mine ? 'Anda' : m.user)} · ${esc(m.time)}</div>` +
    `<div class="body">${esc(m.body)}</div></div>`;
}

function roomListHtml(rooms, activeId) {
  return rooms.map((r) => `<a href="/chat/${r.id}" class="room${r.id === activeId ? ' on' : ''}">
<span class="rt"><b>${esc(r.title)}</b>${r.kind === 'group' ? ' <small class="muted">grup</small>' : ''}</span>
<span class="count" data-room-count="${r.id}"${r.unread ? '' : ' hidden'}>${r.unread}</span>
<small class="muted prev">${r.last ? esc((r.last.name ? r.last.name + ': ' : '') + r.last.body.slice(0, 60)) : 'Belum ada pesan'}</small></a>`).join('');
}

function userOptions(users, meId) {
  return users.filter((u) => u.id !== meId)
    .map((u) => `<option value="${u.id}">${esc(u.name)} (${esc(ROLE_LABEL[u.role] || u.role)})</option>`).join('');
}

function userChecks(users, meId, exclude = new Set()) {
  const list = users.filter((u) => u.id !== meId && !exclude.has(u.id));
  if (!list.length) return '<p class="small muted">Tidak ada petugas lain yang bisa dipilih.</p>';
  return list.map((u) => `<label class="choice"><input type="checkbox" name="members" value="${u.id}"> ${esc(u.name)}
<small class="muted">${esc(ROLE_LABEL[u.role] || u.role)}</small></label>`).join('');
}

function register(app, { page }) {
  const roomOr404 = (c) => {
    const room = C.getRoom(c.params.id);
    if (!room || !C.isMember(room, c.user.id)) throw new HttpError(404, 'Percakapan tidak ditemukan.');
    return room;
  };
  const fail = (c, back, e) => {
    if (!(e instanceof C.ChatError)) throw e;
    if (wantsJson(c)) return c.json({ error: e.message }, 400);
    return c.redirect(back, e.message, 'err');
  };

  app.get('/chat/unread', (c) => c.json({ total: C.unreadTotal(c.user.id) }));

  // Buka percakapan yang terakhir aktif (selalu ada: "Semua Petugas")
  app.get('/chat', (c) => {
    const rooms = C.roomsFor(c.user.id);
    // Teruskan pesan flash (mis. "Anda keluar dari grup") ke halaman tujuan
    c.redirect(`/chat/${rooms.length ? rooms[0].id : C.ALL_ROOM}`, c.flash && c.flash.message, c.flash && c.flash.type);
  });

  app.get('/chat/:id', (c) => {
    const room = roomOr404(c);
    const me = c.user.id;
    const before = c.query.get('before');
    const { list, more } = C.messages(room, me, { before });
    if (!before && list.length) C.markRead(room, me, list[list.length - 1].id);
    const rooms = C.roomsFor(me);
    const users = C.activeUsers();
    const mem = C.members(room);
    const title = C.title(room, me);
    const lastId = list.length ? list[list.length - 1].id : 0;
    const sub = room.kind === 'all' ? `Semua petugas aktif (${mem.length} orang)`
      : room.kind === 'dm' ? 'Pesan langsung' : `${mem.length} anggota: ${mem.map((u) => u.name).join(', ')}`;
    page(c, 'Chat', 'chat', `<div class="chat">
<aside class="chat-side">
<div class="chat-rooms">${roomListHtml(rooms, room.id)}</div>
<details class="card chat-new"${rooms.length <= 1 ? ' open' : ''}><summary>Pesan langsung</summary>
<form method="post" action="/chat/dm"><div class="field"><select name="user_id" required><option value="">Pilih petugas…</option>${userOptions(users, me)}</select></div>
<button class="btn pri sm" type="submit">Mulai chat</button></form></details>
<details class="card chat-new"><summary>Buat grup</summary>
<form method="post" action="/chat/group"><div class="field"><label>Nama grup</label><input type="text" name="name" maxlength="60" required placeholder="mis. Tim Pelayanan"></div>
<div class="field"><label>Anggota</label>${userChecks(users, me)}</div>
<button class="btn pri sm" type="submit">Buat grup</button></form></details>
</aside>
<section class="chat-main card">
<div class="chat-head"><div><h2>${esc(title)}</h2><div class="small muted">${esc(sub)}</div></div>
${room.kind === 'group' ? `<div class="actions"><details class="chat-add"><summary class="btn sm">Tambah anggota</summary>
<form method="post" action="/chat/${room.id}/add">${userChecks(users, me, new Set(mem.map((u) => u.id)))}
<button class="btn pri sm" type="submit">Tambahkan</button></form></details>
<form method="post" action="/chat/${room.id}/leave" data-confirm="Keluar dari grup ini? Anda tidak akan menerima pesan grup lagi.">
<button class="btn sm bad" type="submit">Keluar grup</button></form></div>` : ''}</div>
<div class="chat-log" id="chat-log" data-room="${room.id}" data-last="${lastId}">
${more ? `<p class="center small"><a href="/chat/${room.id}?before=${list[0].id}">Muat pesan sebelumnya</a></p>` : ''}
${before ? `<p class="center small"><a href="/chat/${room.id}">Kembali ke pesan terbaru</a></p>` : ''}
${list.length ? list.map(msgHtml).join('') : '<p class="muted center chat-empty">Belum ada pesan. Mulai percakapan di bawah.</p>'}
</div>
<form class="chat-form" id="chat-form" method="post" action="/chat/${room.id}/send">
<textarea name="body" maxlength="${C.MAX_BODY}" required placeholder="Tulis pesan… (Enter = kirim, Shift+Enter = baris baru)"></textarea>
<button class="btn pri" type="submit">Kirim</button></form>
</section></div>`);
  });

  app.post('/chat/:id/send', (c) => {
    const room = roomOr404(c);
    let msg;
    try { msg = C.send(room, c.user.id, c.body.get('body')); } catch (e) { return fail(c, `/chat/${room.id}`, e); }
    if (wantsJson(c)) return c.json({ message: msg, html: msgHtml(msg) });
    c.redirect(`/chat/${room.id}`);
  });

  // Pesan baru setelah id tertentu + jumlah belum dibaca per ruang (dipanggil JS tiap 3 detik)
  app.get('/chat/:id/poll', (c) => {
    const room = roomOr404(c);
    const list = C.messagesAfter(room, c.user.id, c.query.get('after'));
    if (list.length && c.query.get('seen') === '1') C.markRead(room, c.user.id, list[list.length - 1].id);
    const rooms = C.roomsFor(c.user.id);
    c.json({
      messages: list.map((m) => ({ id: m.id, html: msgHtml(m) })),
      rooms: rooms.map((r) => ({ id: r.id, unread: r.unread })),
      total: rooms.reduce((n, r) => n + r.unread, 0),
    });
  });

  app.post('/chat/dm', (c) => {
    try { c.redirect(`/chat/${C.directRoom(c.user.id, c.body.get('user_id'), c.ip).id}`); } catch (e) { fail(c, '/chat', e); }
  });

  app.post('/chat/group', (c) => {
    try {
      const room = C.createGroup(c.user.id, c.body.get('name'), c.body.getAll('members'), c.ip);
      c.redirect(`/chat/${room.id}`, `Grup "${room.name}" dibuat.`);
    } catch (e) { fail(c, '/chat', e); }
  });

  app.post('/chat/:id/add', (c) => {
    const room = roomOr404(c);
    try {
      const n = C.addMembers(room, c.user.id, c.body.getAll('members'), c.ip);
      c.redirect(`/chat/${room.id}`, n ? `${n} anggota ditambahkan.` : 'Semua yang dipilih sudah menjadi anggota.');
    } catch (e) { fail(c, `/chat/${room.id}`, e); }
  });

  app.post('/chat/:id/leave', (c) => {
    const room = roomOr404(c);
    try { C.leave(room, c.user.id, c.ip); c.redirect('/chat', 'Anda keluar dari grup.'); } catch (e) { fail(c, `/chat/${room.id}`, e); }
  });
}

module.exports = { register };
