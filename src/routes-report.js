'use strict';
// Halaman Laporan per form: angka ringkas, grafik tren, status, petugas, penyetuju, sebaran jawaban
const { HttpError } = require('./http');
const db = require('./db');
const F = require('./forms');
const R = require('./report');
const C = require('./charts');
const { buildXlsx } = require('./xlsx');
const { esc, today } = require('./util');

function periodBar(base, per) {
  const link = (p, l) => `<a class="pill${per.preset === p ? ' on' : ''}" href="${base}?p=${p}">${esc(l)}</a>`;
  return `<div class="periodbar noprint"><div class="pills">${Object.entries(R.PRESETS).map(([k, v]) => link(k, v.label)).join('')}</div>
<form class="filters" method="get" action="${base}"><input type="date" name="dari" value="${esc(per.from)}" aria-label="Dari tanggal">
<span class="muted">–</span><input type="date" name="sampai" value="${esc(per.to)}" aria-label="Sampai tanggal"><button class="btn sm" type="submit">Terapkan</button></form></div>`;
}

// Bagian status; untuk satu form, status yang tidak mungkin terjadi (dan nol) tidak ditampilkan
const STATUS_PARTS = (s, form = null) => [
  { label: 'Tercatat', v: s.tercatat, color: C.STATUS_COLOR.tercatat },
  { label: 'Menunggu persetujuan', v: s.menunggu, color: C.STATUS_COLOR.menunggu, show: !form || form.approval },
  { label: 'Baru (belum diproses)', v: s.baru, color: C.STATUS_COLOR.baru, show: !form || form.is_public },
  { label: 'Ditolak', v: s.ditolak, color: C.STATUS_COLOR.ditolak, show: !form || form.is_public || form.approval },
  { label: 'Batal', v: s.batal, color: C.STATUS_COLOR.batal },
].filter((p) => p.show !== 0 && p.show !== false || p.v > 0);

function kpi(label, value, sub = '', cls = '') {
  return `<div class="stat ${cls}"><span class="stat-l">${esc(label)}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
}

function register(app, { page, needReports }) {
  const formOr404 = (id) => {
    const f = F.getForm(id, { includeArchived: false });
    if (!f) throw new HttpError(404, 'Form tidak ditemukan.');
    return f;
  };

  app.get('/forms/:id/ringkasan', (c) => c.redirect(`/forms/${c.params.id}/laporan`));

  app.get('/forms/:id/laporan', (c) => {
    needReports(c);
    const f = formOr404(c.params.id);
    const per = R.period(c.query);
    const rep = R.formReport(f, per);
    const s = rep.status;
    const qs = per.preset === 'kustom' ? `dari=${per.from}&sampai=${per.to}` : `p=${per.preset}`;
    const unitLabel = rep.series.daily ? 'per hari' : 'per bulan';
    const pending = s.baru + s.menunggu;

    const perUser = rep.perUser.map((u) => ({ label: u.name, v: u.input + u.proses + u.putus }));
    const qBlocks = rep.questions.map((x) => {
      const items = Object.entries(x.tally).map(([k, n]) => ({ label: k, v: n }));
      return `<div class="card"><div class="card-h"><h3>${esc(x.label)}</h3><span class="muted small">${C.fmtN(x.answered)} jawaban</span></div>
${x.average != null ? `<p class="bigavg"><b>${x.average.toLocaleString('id-ID')}</b> <span class="muted">rata-rata dari skala ${x.options.min}–${x.options.max}</span></p>` : ''}
${C.hbars(items, { total: x.type === 'checkbox' ? null : x.answered, unit: 'jawaban', empty: 'Belum ada jawaban.' })}
${C.tableView(['Jawaban', 'Jumlah'], items.map((i) => [i.label, i.v]))}</div>`;
    }).join('');

    const body = `
<div class="page-sub"><a href="/forms/${f.id}">‹ ${esc(f.title)}</a><span class="muted">Periode: <b>${esc(per.label)}</b> (${esc(R.fmtDay(per.from))} ${per.from.slice(0, 4)} – ${esc(R.fmtDay(per.to))} ${per.to.slice(0, 4)})</span></div>
<div class="toolbar">${periodBar(`/forms/${f.id}/laporan`, per)}
<div class="actions noprint"><a class="btn" href="/forms/${f.id}/laporan/export?${qs}">Export Excel</a><button class="btn" type="button" data-print>Cetak</button></div></div>
<div class="grid g5 kpis">
${kpi('Data masuk', C.fmtN(rep.total), rep.source.publik ? `${C.fmtN(rep.source.publik)} dari form publik` : '')}
${kpi('Tercatat', C.fmtN(s.tercatat), rep.total ? `${C.fmtPct(s.tercatat, rep.total)} dari data masuk` : '', 'k-good')}
${kpi('Dalam proses', C.fmtN(pending), f.approval ? `${C.fmtN(s.menunggu)} menunggu persetujuan` : 'belum diproses', pending ? 'k-warn' : '')}
${kpi('Ditolak', C.fmtN(s.ditolak))}
${kpi('Batal', C.fmtN(s.batal))}
</div>
<div class="card"><div class="card-h"><h2>Data masuk ${unitLabel}</h2><span class="muted small">${C.fmtN(rep.total)} data</span></div>
${C.columns(rep.series.points, { title: `Data masuk ${unitLabel}` })}
${C.tableView([rep.series.daily ? 'Tanggal' : 'Bulan', 'Data masuk'], rep.series.points.map((p) => [p.label, p.v]))}</div>
<div class="grid g2">
<div class="card"><div class="card-h"><h2>Status</h2></div>${C.segbar(STATUS_PARTS(s, f))}</div>
<div class="card"><div class="card-h"><h2>Waktu layanan</h2></div><dl class="kv">
${f.is_public ? `<dt>Rata-rata waktu proses isian publik</dt><dd><b>${esc(R.fmtHours(rep.procTime))}</b>${rep.procTime ? ` <span class="muted small">dari ${C.fmtN(rep.procTime.n)} isian</span>` : ''}</dd>` : ''}
${f.approval || rep.apprTime ? `<dt>Rata-rata waktu persetujuan</dt><dd><b>${esc(R.fmtHours(rep.apprTime))}</b>${rep.apprTime ? ` <span class="muted small">dari ${C.fmtN(rep.apprTime.n)} keputusan</span>` : ''}</dd>` : ''}
<dt>Sumber data</dt><dd>${C.fmtN(rep.source.internal || 0)} dicatat petugas${f.is_public ? ` · ${C.fmtN(rep.source.publik || 0)} form publik` : ''}</dd>
<dt>Jenis form</dt><dd>${f.approval ? 'Butuh persetujuan sebelum dapat nomor' : 'Langsung tercatat'}</dd>
</dl></div></div>
<div class="grid g2">
<div class="card"><div class="card-h"><h2>Per petugas</h2><span class="muted small">input, proses &amp; keputusan</span></div>
${C.hbars(perUser, { unit: 'data' })}
${C.tableView(['Petugas', 'Input', 'Proses publik', 'Keputusan persetujuan'], rep.perUser.map((u) => [u.name, u.input, u.proses, u.putus]))}</div>
${f.approval || rep.approvals.length ? `<div class="card"><div class="card-h"><h2>Per penyetuju</h2><span class="muted small">disetujui / ditolak</span></div>
${C.hbars(rep.approvals.map((a) => ({ label: a.atas_nama ? `${a.name} (a.n. ${a.atas_nama})` : a.name, v: a.setuju + a.tolak })), { unit: 'keputusan', empty: 'Belum ada keputusan.' })}
${C.tableView(['Penyetuju', 'Atas nama', 'Disetujui', 'Ditolak'], rep.approvals.map((a) => [a.name, a.atas_nama || '—', a.setuju, a.tolak]))}</div>` : '<div></div>'}
</div>
${qBlocks ? `<h2 class="sec-title">Sebaran jawaban</h2><div class="grid g2">${qBlocks}</div>` : ''}`;
    page(c, `Laporan: ${f.title}`, 'forms', body);
  });

  app.get('/forms/:id/laporan/export', (c) => {
    needReports(c);
    const f = formOr404(c.params.id);
    const per = R.period(c.query);
    const rep = R.formReport(f, per);
    const s = rep.status;
    const sheets = [
      { name: 'Ringkasan', rows: [['Laporan', f.title], ['Periode', `${per.from} s.d. ${per.to}`], [],
        ['Data masuk', rep.total], ['Tercatat', s.tercatat], ['Menunggu persetujuan', s.menunggu], ['Baru', s.baru],
        ['Ditolak', s.ditolak], ['Batal', s.batal], [],
        ['Rata-rata waktu proses publik', R.fmtHours(rep.procTime)], ['Rata-rata waktu persetujuan', R.fmtHours(rep.apprTime)]] },
      { name: rep.series.daily ? 'Per hari' : 'Per bulan', rows: [[rep.series.daily ? 'Tanggal' : 'Bulan', 'Data masuk'], ...rep.series.points.map((p) => [p.key, p.v])] },
      { name: 'Per petugas', rows: [['Petugas', 'Input', 'Proses publik', 'Keputusan persetujuan'], ...rep.perUser.map((u) => [u.name, u.input, u.proses, u.putus])] },
    ];
    if (rep.approvals.length) sheets.push({ name: 'Per penyetuju', rows: [['Penyetuju', 'Atas nama', 'Disetujui', 'Ditolak'], ...rep.approvals.map((a) => [a.name, a.atas_nama || '', a.setuju, a.tolak])] });
    if (rep.questions.length) {
      const rows = [['Pertanyaan', 'Jawaban', 'Jumlah']];
      for (const x of rep.questions) for (const [k, n] of Object.entries(x.tally)) rows.push([x.label, k, n]);
      sheets.push({ name: 'Sebaran jawaban', rows });
    }
    db.audit(c.user.id, 'form.report_export', 'form', f.id, { dari: per.from, sampai: per.to }, c.ip);
    c.send(200, buildXlsx(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      { 'Content-Disposition': `attachment; filename="laporan_${f.slug}_${today()}.xlsx"` });
  });
}

module.exports = { register, periodBar, STATUS_PARTS, kpi };
