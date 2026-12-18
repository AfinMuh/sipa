'use strict';
// Server publik (port 7421, lihat config.js): hanya formulir untuk pengunjung
const { createApp } = require('./http');
const db = require('./db');
const F = require('./forms');
const ui = require('./ui');
const { esc, token } = require('./util');
const { PRINT_CSS } = require('./print');

function build({ log }) {
  const app = createApp({ onError: (e) => log(`[publik] ${e.stack || e.message}`) });

  app.get('/assets/app.css', (c) => c.send(200, ui.CSS, 'text/css; charset=utf-8'));
  app.get('/assets/app.js', (c) => c.send(200, ui.JS, 'text/javascript; charset=utf-8'));
  app.get('/assets/print.css', (c) => c.send(200, PRINT_CSS, 'text/css; charset=utf-8'));
  app.get('/favicon.ico', (c) => c.send(204, ''));

  const deviceId = (c) => {
    let id = c.cookies.sipa_dev;
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = token(18);
      c.setCookie('sipa_dev', id, { maxAge: 60 * 60 * 24 * 365 });
    }
    return id;
  };

  app.get('/', (c) => {
    const s = db.getSettings();
    const forms = F.listForms().filter((f) => f.is_public && F.availability(f).open);
    const body = forms.length
      ? `<h1 style="text-align:center;margin-bottom:14px">Pilih Formulir</h1>${forms.map((f) => `<a class="card" style="display:block;text-decoration:none;color:inherit" href="/f/${esc(f.slug)}">
<b style="font-size:17px">${esc(f.title)}</b>${f.description ? `<p class="muted small" style="margin:4px 0 0">${esc(f.description)}</p>` : ''}</a>`).join('')}`
      : '<div class="card empty">Belum ada formulir yang dibuka.</div>';
    c.html(ui.publicPage('Formulir', body, s));
  });

  function formPage(c, form, values = {}, errors = {}, message = null, consent = false) {
    const s = db.getSettings();
    const av = F.availability(form);
    if (!av.open) {
      return c.html(ui.publicPage(form ? form.title : 'Formulir', `<div class="card"><h1>${esc(form ? form.title : 'Formulir')}</h1>
<p>${esc(av.reason)}</p><p><a href="/">Lihat formulir lain</a></p></div>`, s), form ? 200 : 404);
    }
    deviceId(c);
    const consentBlock = form.consent_text ? `<div class="field${errors._consent ? ' has-err' : ''}">
<label class="choice"><input type="checkbox" name="_consent" value="1"${consent ? ' checked' : ''} required> <span>${esc(form.consent_text)}</span></label>
${errors._consent ? `<div class="err">${esc(errors._consent)}</div>` : ''}</div>` : '';
    c.html(ui.publicPage(form.title, `<div class="card">
<h1>${esc(form.title)}</h1>${form.description ? `<p class="muted">${esc(form.description)}</p>` : ''}
<p class="small muted"><span class="req">*</span> wajib diisi</p>
${message ? `<div class="flash err">${esc(message)}</div>` : ''}
<form method="post" action="/f/${esc(form.slug)}" novalidate>
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
${ui.renderFields(form, values, errors)}
${consentBlock}
<button class="btn pri" type="submit">Kirim</button>
</form></div>`, s));
  }

  app.get('/f/:slug', (c) => formPage(c, F.getForm(c.params.slug)));

  app.post('/f/:slug', (c) => {
    const form = F.getForm(c.params.slug);
    if (!form) return formPage(c, null);
    const raw = F.answersFromBody(form, c.body);
    try {
      const r = F.submitPublic(form.slug, raw, {
        device_id: deviceId(c), ip: c.ip, user_agent: c.req.headers['user-agent'],
        consent: c.body.get('_consent') === '1', honeypot: c.body.get('website'),
      });
      c.redirect(`/f/${form.slug}/selesai/${encodeURIComponent(r.reg_code)}`);
    } catch (e) {
      if (!(e instanceof F.FormError)) throw e;
      formPage(c, form, raw, (e.details && !e.details.list) ? e.details : {}, e.message, c.body.get('_consent') === '1');
    }
  });

  app.get('/f/:slug/selesai/:code', (c) => {
    const s = db.getSettings();
    const form = F.getForm(c.params.slug);
    const rec = form && db.q('SELECT reg_code, device_id, created_at FROM records WHERE form_id = ? AND reg_code = ?').get(form.id, c.params.code);
    // Kode hanya ditampilkan ke perangkat yang mengirim
    if (!rec || rec.device_id !== c.cookies.sipa_dev) {
      return c.html(ui.publicPage('Terkirim', '<div class="card"><h1>Terkirim</h1><p>Isian sudah diterima.</p></div>', s));
    }
    c.html(ui.publicPage('Terkirim', `<div class="card" style="text-align:center">
<h1>Berhasil terkirim</h1><p>${esc(form.success_message || '')}</p>
<div class="regcode">${esc(rec.reg_code)}</div>
<p class="small muted">Simpan atau screenshot layar ini. Tunjukkan kode ke petugas.</p>
<p><a href="/f/${esc(form.slug)}">Isi lagi</a></p></div>`, s));
  });

  return app;
}

module.exports = { build };
