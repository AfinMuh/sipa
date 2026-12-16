'use strict';
// Tampilan: CSS, JS klien, layout, komponen, render field
const { esc, fmtDate, VERSION } = require('./util');
const { STATUS_LABEL } = require('./forms');
const { ROLE_LABEL, can } = require('./auth');

const CSS = `
:root{--bg:#f4f6f8;--card:#fff;--ink:#16202a;--muted:#5d6b78;--line:#dfe4ea;--pri:#0f5c63;--pri-ink:#fff;
--pri-soft:#e3f0f0;--ok:#1d7a46;--ok-soft:#e4f4ea;--warn:#9a6400;--warn-soft:#fdf2dc;--bad:#b42318;--bad-soft:#fde8e6;
--r:10px;--font:"Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}
*{box-sizing:border-box}html,body{margin:0}body{font:15px/1.5 var(--font);color:var(--ink);background:var(--bg)}
a{color:var(--pri)}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:0 0 12px}h3{font-size:15px;margin:18px 0 8px}
p{margin:0 0 10px}.muted{color:var(--muted)}.small{font-size:13px}.mono{font-family:Consolas,"Courier New",monospace}
.shell{display:flex;min-height:100vh}
.side{width:224px;flex:none;background:#0d2a2f;color:#cfe0e1;padding:18px 12px;position:sticky;top:0;height:100vh;overflow:auto}
.brand{font-weight:800;font-size:20px;color:#fff;letter-spacing:.04em;padding:0 10px}.brand small{display:block;font-weight:400;font-size:11px;color:#8fb3b6;letter-spacing:0}
.office{font-size:12px;color:#8fb3b6;padding:4px 10px 14px;border-bottom:1px solid #1f4248;margin-bottom:10px}
.side a{display:flex;justify-content:space-between;align-items:center;color:#cfe0e1;text-decoration:none;padding:8px 10px;border-radius:8px;margin:1px 0}
.side a:hover{background:#163c42}.side a.on{background:#1d4c53;color:#fff;font-weight:600}
.side .grp{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#6f9599;margin:14px 10px 4px}
.side .count{background:#f0b429;color:#1a1300;border-radius:20px;font-size:12px;font-weight:700;padding:0 8px}
.main{flex:1;min-width:0;padding:22px 28px 60px}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:18px;flex-wrap:wrap}
.who{font-size:13px;color:var(--muted);text-align:right}.who form{display:inline}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px;margin-bottom:16px}
.card.narrow{max-width:440px;margin:40px auto}.center-page{padding:16px}
.grid{display:grid;gap:14px}.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.stat{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px}
.stat b{display:block;font-size:26px;line-height:1.2}.stat span{font-size:13px;color:var(--muted)}
.btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:#fff;color:var(--ink);padding:8px 14px;border-radius:8px;font:inherit;font-size:14px;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn:hover{border-color:#b9c3cd}.btn.pri{background:var(--pri);border-color:var(--pri);color:var(--pri-ink)}.btn.pri:hover{background:#0b4a50}
.btn.bad{color:var(--bad);border-color:#f1c2bd}.btn.ok{background:var(--ok);border-color:var(--ok);color:#fff}.btn.sm{padding:5px 10px;font-size:13px}
.btn[disabled]{opacity:.5;cursor:not-allowed}.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.flash{padding:10px 14px;border-radius:8px;margin-bottom:14px;border:1px solid}.flash.ok{background:var(--ok-soft);border-color:#b7e1c6;color:#124d2c}
.flash.err{background:var(--bad-soft);border-color:#f5c2bc;color:#7a1a12}.flash.warn{background:var(--warn-soft);border-color:#f2d9a6;color:#5e3d00}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-weight:600;background:#fafbfc}
tr.void td{color:#8a949e;text-decoration:line-through}tr.void td.keep{text-decoration:none}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:var(--r);background:#fff}.tablewrap table{min-width:640px}
.badge{display:inline-block;font-size:12px;font-weight:600;padding:2px 9px;border-radius:20px;white-space:nowrap}
.b-baru{background:var(--warn-soft);color:var(--warn)}.b-tercatat{background:var(--ok-soft);color:var(--ok)}
.b-ditolak{background:#eceff2;color:#55606b}.b-batal{background:var(--bad-soft);color:var(--bad)}.b-pub{background:var(--pri-soft);color:var(--pri)}
label{display:block;font-weight:600;font-size:14px;margin-bottom:4px}.req{color:var(--bad)}
input[type=text],input[type=password],input[type=number],input[type=email],input[type=tel],input[type=date],input[type=time],input[type=month],input[type=datetime-local],select,textarea{
width:100%;font:inherit;padding:9px 11px;border:1px solid #c9d1d9;border-radius:8px;background:#fff;color:var(--ink)}
textarea{min-height:84px;resize:vertical}input:focus,select:focus,textarea:focus{outline:2px solid #8cc5c9;outline-offset:0;border-color:var(--pri)}
.field{margin-bottom:16px}.help{font-size:13px;color:var(--muted);margin:-2px 0 6px}.err{color:var(--bad);font-size:13px;margin-top:4px}
.field.has-err input,.field.has-err select,.field.has-err textarea{border-color:var(--bad)}
.choice{display:flex;align-items:flex-start;gap:9px;font-weight:400;padding:8px 10px;border:1px solid var(--line);border-radius:8px;margin-bottom:6px;cursor:pointer;background:#fff}
.choice input{margin-top:4px;width:17px;height:17px;flex:none}.choice:hover{border-color:#b9c3cd}
.scale{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.scale label{font-weight:400}
.scale .pt{display:flex;flex-direction:column;align-items:center;border:1px solid var(--line);border-radius:8px;padding:6px 10px;min-width:44px;cursor:pointer}
.section-h{font-size:16px;margin:24px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--line)}
.row{display:flex;gap:12px;flex-wrap:wrap}.row>*{flex:1;min-width:160px}
.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px}.filters>*{width:auto}.filters input,.filters select{width:auto;min-width:130px}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:14px;flex-wrap:wrap}
.tabs a{padding:8px 12px;text-decoration:none;color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px}.tabs a.on{color:var(--ink);border-color:var(--pri);font-weight:600}
dl.kv{display:grid;grid-template-columns:minmax(140px,220px) 1fr;gap:0;margin:0}dl.kv dt,dl.kv dd{padding:8px 0;border-bottom:1px solid var(--line);margin:0}dl.kv dt{color:var(--muted);font-size:14px}
.pager{display:flex;gap:6px;align-items:center;margin-top:12px}
.bar{height:8px;background:var(--pri);border-radius:4px;min-width:2px}.barrow{display:grid;grid-template-columns:90px 1fr 40px;gap:8px;align-items:center;font-size:13px;margin:3px 0}
.qr{width:160px;height:160px}.qr svg{width:100%;height:100%}
.urlbox{display:flex;gap:8px;align-items:center;background:#f7f9fa;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-family:Consolas,monospace;font-size:14px;word-break:break-all}
.empty{text-align:center;color:var(--muted);padding:30px 10px}
.fcard{border:1px solid var(--line);border-radius:var(--r);padding:12px;margin-bottom:10px;background:#fff}
.fcard.sec{background:#f7f9fa}.fhead{display:flex;gap:8px;align-items:center}.fhead select{width:190px;flex:none}.fhead .lbl{flex:1}
.fbody{margin-top:8px;display:grid;gap:8px}.fbody .row>*{min-width:120px}.inline{display:flex;gap:14px;flex-wrap:wrap;font-size:13px}.inline label{font-weight:400;display:flex;gap:6px;align-items:center;margin:0}
.addbar{display:flex;gap:8px;align-items:center;padding:10px;border:1px dashed #b9c3cd;border-radius:var(--r)}
.preview-num{font-family:Consolas,monospace;background:var(--pri-soft);padding:2px 8px;border-radius:6px}
.guide h2{margin-top:22px}.guide ol,.guide ul{padding-left:20px}.guide li{margin:4px 0}
.logo-prev{max-height:60px;margin-top:6px}
.chat{display:grid;grid-template-columns:280px minmax(0,1fr);gap:16px;align-items:start}[hidden]{display:none!important}
.chat-rooms{background:#fff;border:1px solid var(--line);border-radius:var(--r);overflow:hidden;margin-bottom:12px}
.chat-rooms .room{display:grid;grid-template-columns:1fr auto;gap:0 8px;padding:10px 12px;border-bottom:1px solid var(--line);text-decoration:none;color:var(--ink)}
.chat-rooms .room:last-child{border-bottom:0}.chat-rooms .room:hover{background:#f6f8fa}.chat-rooms .room.on{background:var(--pri-soft)}
.chat-rooms .prev{grid-column:1/3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chat .count{background:#f0b429;color:#1a1300;border-radius:20px;font-size:12px;font-weight:700;padding:0 8px;align-self:center}
.chat-new{padding:10px 14px;margin-bottom:10px}.chat-new summary{cursor:pointer;font-weight:600}.chat-new form{margin-top:10px}
.chat-main{display:flex;flex-direction:column;height:calc(100vh - 150px);min-height:420px;padding:0;margin:0}
.chat-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.chat-head h2{margin:0}.chat-add summary{list-style:none}.chat-add[open] form{position:absolute;right:28px;z-index:5;background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px;width:280px;box-shadow:0 6px 20px rgba(0,0,0,.08)}
.chat-log{flex:1;overflow-y:auto;padding:14px 16px;background:#f7f9fa;display:flex;flex-direction:column;gap:8px}
.msg{max-width:72%;align-self:flex-start;background:#fff;border:1px solid var(--line);border-radius:12px 12px 12px 4px;padding:7px 11px}
.msg.me{align-self:flex-end;background:var(--pri-soft);border-color:#c5dfe0;border-radius:12px 12px 4px 12px}
.msg .meta{font-size:12px;color:var(--muted);margin-bottom:2px}.msg .body{white-space:pre-wrap;overflow-wrap:anywhere}
.center{text-align:center}.chat-empty{margin:auto}
.chat-form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line);align-items:flex-end}
.chat-form textarea{min-height:44px;height:44px;max-height:160px}
@media (max-width:860px){.chat{grid-template-columns:1fr}.chat-main{height:70vh}.msg{max-width:88%}}
@media (max-width:860px){.shell{display:block}.side{position:static;width:auto;height:auto;padding:10px;display:flex;flex-wrap:wrap;gap:2px}
.side .grp,.office{display:none}.brand{width:100%;padding:4px 8px 8px}.side a{padding:6px 10px;font-size:14px}.main{padding:16px}
.g2,.g3,.g4{grid-template-columns:1fr 1fr}dl.kv{grid-template-columns:1fr}dl.kv dt{border:0;padding-bottom:0}.fhead{flex-wrap:wrap}.fhead select{width:100%}}
@media print{.side,.top .who,.noprint,.actions{display:none!important}.main{padding:0}.card{border:0;padding:0}body{background:#fff}}
/* Halaman publik (HP) */
.pub{max-width:640px;margin:0 auto;padding:18px 14px 40px}.pub-head{text-align:center;margin:8px 0 18px}
.pub-head .org{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.pub-head img{max-height:56px;margin-bottom:6px}
.pub .card{padding:18px 16px}.pub .btn.pri{width:100%;justify-content:center;padding:13px;font-size:16px}
.regcode{font-family:Consolas,monospace;font-size:30px;font-weight:800;letter-spacing:.04em;text-align:center;padding:16px;border:2px dashed var(--pri);border-radius:12px;margin:14px 0;background:var(--pri-soft)}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
`;

const JS = `
(function(){
  document.addEventListener('submit', function(e){
    var m = e.target.getAttribute('data-confirm');
    if (m && !confirm(m)) e.preventDefault();
  });
  document.querySelectorAll('[data-print]').forEach(function(b){ b.addEventListener('click', function(){ window.print(); }); });
  // Halaman yang menunggu proses di server (mis. unduh update): muat ulang tiap N detik
  var rf = document.querySelector('[data-refresh]');
  if (rf) setTimeout(function(){ location.reload(); }, (Number(rf.getAttribute('data-refresh')) || 2) * 1000);
  document.querySelectorAll('[data-autosubmit]').forEach(function(s){ s.addEventListener('change', function(){ s.form.submit(); }); });
  document.querySelectorAll('[data-copy]').forEach(function(b){ b.addEventListener('click', function(){
    var t = b.getAttribute('data-copy');
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function(){ b.textContent='Tersalin'; });
    else { var i=document.createElement('textarea'); i.value=t; document.body.appendChild(i); i.select(); document.execCommand('copy'); i.remove(); b.textContent='Tersalin'; }
  }); });

  // Logo kop -> data URL
  var lf = document.getElementById('logo_file');
  if (lf) lf.addEventListener('change', function(){
    var f = lf.files[0]; if (!f) return;
    if (f.size > 400*1024) { alert('Logo maksimal 400 KB.'); lf.value=''; return; }
    var r = new FileReader();
    r.onload = function(){ document.getElementById('logo_data_url').value = r.result; var p=document.getElementById('logo_prev'); p.src=r.result; p.hidden=false; };
    r.readAsDataURL(f);
  });
  var lc = document.getElementById('logo_clear');
  if (lc) lc.addEventListener('click', function(){ document.getElementById('logo_data_url').value=''; var p=document.getElementById('logo_prev'); p.hidden=true; });

  // Pratinjau format nomor
  var nf = document.getElementById('number_format');
  function romawi(m){ return ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][m]; }
  function numPrev(){
    var out = document.getElementById('num_preview'); if (!out) return;
    var d = new Date(), code = (document.getElementById('number_code').value||'KODE').toUpperCase();
    var padn = parseInt(document.getElementById('number_pad').value||'4',10)||4;
    var s = (nf.value||'').replace(/\\{KODE\\}/g, code).replace(/\\{NO\\}/g, String(1).padStart(padn,'0'))
      .replace(/\\{ROMAWI\\}/g, romawi(d.getMonth())).replace(/\\{BLN\\}/g, String(d.getMonth()+1).padStart(2,'0'))
      .replace(/\\{THN\\}/g, d.getFullYear()).replace(/\\{TGL\\}/g, String(d.getDate()).padStart(2,'0'));
    out.textContent = s;
  }
  if (nf) { ['number_format','number_code','number_pad'].forEach(function(id){ document.getElementById(id).addEventListener('input', numPrev); }); numPrev(); }
  var pubT = document.getElementById('is_public');
  function pubToggle(){ document.querySelectorAll('.pub-only').forEach(function(el){ el.hidden = !pubT.checked; }); }
  if (pubT) { pubT.addEventListener('change', pubToggle); pubToggle(); }

  // ---------------- Form builder ----------------
  var root = document.getElementById('builder');
  if (!root) return;
  var TYPES = JSON.parse(document.getElementById('types-data').textContent);
  var state = JSON.parse(document.getElementById('fields-data').textContent);
  var CHOICE = ['radio','dropdown','checkbox'];
  function el(tag, attrs, kids){ var e=document.createElement(tag); for (var k in (attrs||{})) { if (k==='text') e.textContent=attrs[k]; else if (k==='value') e.value=attrs[k]; else if (k==='checked') e.checked=!!attrs[k]; else e.setAttribute(k, attrs[k]); } (kids||[]).forEach(function(c){ if(c) e.appendChild(c); }); return e; }
  function input(f, prop, ph, type){ var i = el('input', {type: type||'text', placeholder: ph||'', value: f[prop]==null?'':f[prop]}); i.addEventListener('input', function(){ f[prop]=i.value; }); return i; }
  function optInput(f, prop, ph, type){ f.options = f.options && !Array.isArray(f.options) ? f.options : {}; var i = el('input', {type: type||'text', placeholder: ph, value: f.options[prop]==null?'':f.options[prop]}); i.addEventListener('input', function(){ f.options[prop]=i.value; }); return i; }
  function lab(text, inp){ return el('div',{},[el('label',{class:'small',text:text}), inp]); }
  function check(f, prop, text){ var c = el('input',{type:'checkbox', checked: f[prop]}); c.addEventListener('change', function(){ f[prop]=c.checked; }); return el('label',{},[c, document.createTextNode(text)]); }
  function render(){
    root.innerHTML='';
    if (!state.length) root.appendChild(el('p',{class:'empty', text:'Belum ada pertanyaan. Tambahkan di bawah.'}));
    state.forEach(function(f, i){
      var sel = el('select', {'aria-label':'Tipe'}); Object.keys(TYPES).forEach(function(t){ var o=el('option',{value:t,text:TYPES[t]}); if(t===f.type) o.selected=true; sel.appendChild(o); });
      sel.addEventListener('change', function(){ f.type = sel.value; if (CHOICE.indexOf(f.type)>=0 && !Array.isArray(f.options)) f.options=['Pilihan 1','Pilihan 2']; if (f.type==='scale') f.options={min:1,max:5,min_label:'',max_label:''}; if (f.type==='number') f.options={min:'',max:''}; render(); });
      var lbl = input(f,'label', f.type==='section' ? 'Judul bagian' : 'Pertanyaan'); lbl.className='lbl';
      var up = el('button',{type:'button',class:'btn sm',title:'Naik',text:'↑'}); up.disabled = i===0; up.addEventListener('click', function(){ state.splice(i-1,0,state.splice(i,1)[0]); render(); });
      var dn = el('button',{type:'button',class:'btn sm',title:'Turun',text:'↓'}); dn.disabled = i===state.length-1; dn.addEventListener('click', function(){ state.splice(i+1,0,state.splice(i,1)[0]); render(); });
      var del = el('button',{type:'button',class:'btn sm bad',title:'Hapus',text:'Hapus'}); del.addEventListener('click', function(){ if (confirm('Hapus field ini?')) { state.splice(i,1); render(); } });
      var body = el('div',{class:'fbody'});
      if (f.type !== 'section') {
        body.appendChild(el('div',{class:'inline'},[check(f,'required','Wajib diisi'), check(f,'show_in_list','Tampil di daftar data')]));
        body.appendChild(input(f,'help_text','Teks bantuan (opsional)'));
      } else body.appendChild(input(f,'help_text','Keterangan bagian (opsional)'));
      if (CHOICE.indexOf(f.type)>=0) {
        var ta = el('textarea',{placeholder:'Satu pilihan per baris'}); ta.value = (Array.isArray(f.options)?f.options:[]).join('\\n');
        ta.addEventListener('input', function(){ f.options = ta.value.split('\\n'); });
        body.appendChild(el('div',{},[el('label',{class:'small',text:'Pilihan (satu per baris)'}), ta]));
        if (f.type==='checkbox') body.appendChild(el('div',{class:'row'},[lab('Minimal dipilih', input(f,'min_select','Bebas','number')), lab('Maksimal dipilih', input(f,'max_select','Bebas','number'))]));
      }
      if (f.type==='scale') body.appendChild(el('div',{class:'row'},[lab('Angka terendah', optInput(f,'min','1','number')), lab('Angka tertinggi', optInput(f,'max','5','number')), lab('Label terendah', optInput(f,'min_label','mis. Buruk')), lab('Label tertinggi', optInput(f,'max_label','mis. Sangat baik'))]));
      if (f.type==='number') body.appendChild(el('div',{class:'row'},[lab('Nilai minimal', optInput(f,'min','Bebas','number')), lab('Nilai maksimal', optInput(f,'max','Bebas','number'))]));
      root.appendChild(el('div',{class:'fcard'+(f.type==='section'?' sec':'')},[el('div',{class:'fhead'},[sel,lbl,up,dn,del]), body]));
    });
  }
  var addSel = document.getElementById('add_type');
  document.getElementById('add_btn').addEventListener('click', function(){
    var t = addSel.value, f = {type:t, label:'', required:false, show_in_list:false};
    if (CHOICE.indexOf(t)>=0) f.options=['Pilihan 1','Pilihan 2'];
    if (t==='scale') f.options={min:1,max:5,min_label:'',max_label:''};
    if (t==='number') f.options={min:'',max:''};
    state.push(f); render();
    var cards = root.querySelectorAll('.lbl'); if (cards.length) cards[cards.length-1].focus();
  });
  document.getElementById('form-editor').addEventListener('submit', function(){
    document.getElementById('fields_json').value = JSON.stringify(state);
  });
  render();
})();

// Badge "Chat" di menu: perbarui tiap 20 detik di semua halaman petugas
(function(){
  var badgeEl = document.querySelector('[data-chat-total]');
  if (!badgeEl || document.getElementById('chat-log')) return;
  function setBadge(n){ badgeEl.textContent = n; badgeEl.hidden = !n; }
  setInterval(function(){
    fetch('/chat/unread', {headers: {'X-SIPA-Fetch': '1'}}).then(function(r){
      return (r.headers.get('content-type') || '').indexOf('json') >= 0 ? r.json() : null;
    }).then(function(d){ if (d) setBadge(d.total); }).catch(function(){});
  }, 20000);
})();

// Ruang chat: kirim tanpa reload, ambil pesan baru tiap 3 detik
(function(){
  var log = document.getElementById('chat-log');
  var form = document.getElementById('chat-form');
  if (!log || !form) return;
  var room = log.getAttribute('data-room');
  var last = Number(log.getAttribute('data-last')) || 0;
  var box = form.querySelector('textarea');
  var btn = form.querySelector('button');
  var busy = false, sending = false;
  var atBottom = function(){ return log.scrollHeight - log.scrollTop - log.clientHeight < 60; };
  var toBottom = function(){ log.scrollTop = log.scrollHeight; };
  // Hanya HTML dari server (sudah di-escape) yang ditempel ke halaman
  function add(id, html){
    if (id <= last || log.querySelector('[data-id="' + id + '"]')) return;
    var empty = log.querySelector('.chat-empty'); if (empty) empty.remove();
    var t = document.createElement('template'); t.innerHTML = html;
    log.appendChild(t.content.firstChild);
    last = Math.max(last, id);
  }
  function isJson(r){ return (r.headers.get('content-type') || '').indexOf('json') >= 0; }
  function sessionGone(){ location.href = '/login'; }
  var totalEl = document.querySelector('[data-chat-total]');
  function poll(){
    if (busy) return; busy = true;
    var seen = document.visibilityState === 'visible' ? '1' : '0';
    fetch('/chat/' + room + '/poll?after=' + last + '&seen=' + seen, {headers: {'X-SIPA-Fetch': '1'}}).then(function(r){
      if (!isJson(r)) { sessionGone(); return null; }
      return r.json();
    }).then(function(d){
      if (!d) return;
      var stick = atBottom();
      d.messages.forEach(function(m){ add(m.id, m.html); });
      if (d.messages.length && stick) toBottom();
      d.rooms.forEach(function(x){
        var el = document.querySelector('[data-room-count="' + x.id + '"]');
        if (el && String(x.id) !== room) { el.textContent = x.unread; el.hidden = !x.unread; }
      });
      if (totalEl) { totalEl.textContent = d.total; totalEl.hidden = !d.total; }
    }).catch(function(){}).then(function(){ busy = false; });
  }
  form.addEventListener('submit', function(e){
    e.preventDefault();
    var text = box.value.trim();
    if (!text || sending) return;
    sending = true; btn.disabled = true;
    fetch(form.action, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded', 'X-SIPA-Fetch': '1'},
      body: 'body=' + encodeURIComponent(box.value)}).then(function(r){
      if (!isJson(r)) { sessionGone(); return null; }
      return r.json();
    }).then(function(d){
      if (!d) return;
      if (d.error) { alert(d.error); return; }
      add(d.message.id, d.html); box.value = ''; toBottom();
    }).catch(function(){ alert('Pesan gagal terkirim. Periksa koneksi ke server SIPA lalu coba lagi.'); })
      .then(function(){ sending = false; btn.disabled = false; box.focus(); });
  });
  box.addEventListener('keydown', function(e){
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', {cancelable: true})); }
  });
  toBottom(); box.focus();
  setInterval(poll, 3000);
  document.addEventListener('visibilitychange', function(){ if (document.visibilityState === 'visible') poll(); });
})();
`;

function badge(status) {
  return `<span class="badge b-${status}">${esc(STATUS_LABEL[status] || status)}</span>`;
}

function flashHtml(f) {
  return f ? `<div class="flash ${f.type === 'err' ? 'err' : f.type === 'warn' ? 'warn' : 'ok'}">${esc(f.message)}</div>` : '';
}

function layout(ctx, { title, active = '', body, inbox = 0, chat = 0, office = '' }) {
  const u = ctx.user;
  const nav = (href, label, key, extra = '') =>
    `<a href="${href}" class="${active === key ? 'on' : ''}"><span>${label}</span>${extra}</a>`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — SIPA</title><link rel="stylesheet" href="/assets/app.css"></head><body>
<div class="shell"><nav class="side">
<div class="brand">SIPA<small>Sistem Pencatatan</small></div><div class="office">${esc(office)}</div>
${nav('/', 'Beranda', 'home')}
${nav('/inbox', 'Kotak Masuk', 'inbox', inbox ? `<span class="count">${inbox}</span>` : '')}
${nav('/chat', 'Chat', 'chat', `<span class="count" data-chat-total${chat ? '' : ' hidden'}>${chat}</span>`)}
${nav('/data', 'Semua Data', 'data')}
${nav('/forms', 'Form &amp; Layanan', 'forms')}
${nav('/rekap', 'Rekap', 'rekap')}
<div class="grp">Kelola</div>
${can(u, 'admin') ? nav('/users', 'Pengguna', 'users') : ''}
${can(u, 'admin') ? nav('/settings', 'Pengaturan', 'settings') : ''}
${can(u, 'admin') ? nav('/backup', 'Backup', 'backup') : ''}
${can(u, 'admin') ? nav('/audit', 'Log Aktivitas', 'audit') : ''}
${nav('/akses', 'Cara Akses', 'akses')}
${nav('/panduan', 'Panduan', 'panduan')}
${nav('/account', 'Akun Saya', 'account')}
</nav><main class="main">
<div class="top"><div><h1>${esc(title)}</h1></div>
<div class="who">${esc(u.name)} · ${esc(ROLE_LABEL[u.role])}<br>
<form method="post" action="/logout"><button class="btn sm" type="submit">Keluar</button></form></div></div>
${flashHtml(ctx.flash)}
${body}
<p class="small muted noprint" style="margin-top:30px">SIPA ${VERSION}</p>
</main></div><script src="/assets/app.js"></script></body></html>`;
}

function bare(title, body, flash) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — SIPA</title><link rel="stylesheet" href="/assets/app.css"></head>
<body class="center-page">${flashHtml(flash)}${body}<script src="/assets/app.js"></script></body></html>`;
}

function publicPage(title, body, settings) {
  const logo = settings.logo_data_url ? `<img src="${esc(settings.logo_data_url)}" alt="">` : '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="stylesheet" href="/assets/app.css"></head><body>
<div class="pub"><div class="pub-head">${logo}<div class="org">${esc(settings.office_name || '')}</div></div>${body}
<p class="small muted" style="text-align:center;margin-top:20px">Data dikirim ke komputer kantor melalui jaringan lokal.</p></div></body></html>`;
}

// Input field untuk form (publik, input petugas, edit)
function renderFields(form, values = {}, errors = {}) {
  return form.fields.map((f) => {
    if (f.type === 'section') {
      return `<h3 class="section-h">${esc(f.label)}</h3>${f.help_text ? `<p class="help">${esc(f.help_text)}</p>` : ''}`;
    }
    const name = `a_${f.field_key}`;
    const id = `in_${f.field_key}`;
    const v = values[f.field_key];
    const req = f.required ? ' required' : '';
    const star = f.required ? ' <span class="req">*</span>' : '';
    const opt = f.options || {};
    let control = '';
    const textAttrs = (t, extra = '') => `<input type="${t}" id="${id}" name="${name}" value="${esc(v ?? '')}"${req}${extra}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>`;
    switch (f.type) {
      case 'short_text': control = textAttrs('text', ' maxlength="200"'); break;
      case 'paragraph': control = `<textarea id="${id}" name="${name}" maxlength="2000"${req}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>${esc(v ?? '')}</textarea>`; break;
      case 'number': control = textAttrs('number', ` step="any"${opt.min != null ? ` min="${opt.min}"` : ''}${opt.max != null ? ` max="${opt.max}"` : ''} inputmode="decimal"`); break;
      case 'email': control = textAttrs('email', ' autocomplete="email"'); break;
      case 'phone': control = textAttrs('tel', ' inputmode="tel" autocomplete="tel"'); break;
      case 'date': control = textAttrs('date'); break;
      case 'time': control = textAttrs('time'); break;
      case 'radio':
        control = f.options.map((o) => `<label class="choice"><input type="radio" name="${name}" value="${esc(o)}"${v === o ? ' checked' : ''}${req}> <span>${esc(o)}</span></label>`).join('');
        break;
      case 'dropdown':
        control = `<select id="${id}" name="${name}"${req}><option value="">— Pilih —</option>${f.options.map((o) => `<option${v === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
        break;
      case 'checkbox': {
        const sel = Array.isArray(v) ? v : [];
        const hint = [f.min_select ? `minimal ${f.min_select}` : '', f.max_select ? `maksimal ${f.max_select}` : ''].filter(Boolean).join(', ');
        control = (hint ? `<p class="help">Boleh pilih lebih dari satu (${hint}).</p>` : '<p class="help">Boleh pilih lebih dari satu.</p>') +
          f.options.map((o) => `<label class="choice"><input type="checkbox" name="${name}" value="${esc(o)}"${sel.includes(o) ? ' checked' : ''}> <span>${esc(o)}</span></label>`).join('');
        break;
      }
      case 'scale': {
        const pts = [];
        for (let i = opt.min; i <= opt.max; i++) {
          pts.push(`<label class="pt"><span>${i}</span><input type="radio" name="${name}" value="${i}"${String(v) === String(i) ? ' checked' : ''}${req}></label>`);
        }
        control = `<div class="scale">${opt.min_label ? `<span class="small muted">${esc(opt.min_label)}</span>` : ''}${pts.join('')}${opt.max_label ? `<span class="small muted">${esc(opt.max_label)}</span>` : ''}</div>`;
        break;
      }
      default: control = '';
    }
    const err = errors[f.field_key];
    const forAttr = ['radio', 'checkbox', 'scale'].includes(f.type) ? '' : ` for="${id}"`;
    return `<div class="field${err ? ' has-err' : ''}"><label${forAttr}>${esc(f.label)}${star}</label>
${f.help_text ? `<p class="help">${esc(f.help_text)}</p>` : ''}${control}${err ? `<div class="err">${esc(err)}</div>` : ''}</div>`;
  }).join('\n');
}

function pager(base, page, pages) {
  if (pages <= 1) return '';
  const link = (p, t) => `<a class="btn sm" href="${base}${base.includes('?') ? '&' : '?'}page=${p}">${t}</a>`;
  return `<div class="pager">${page > 1 ? link(page - 1, '‹ Sebelumnya') : ''}<span class="small muted">Halaman ${page} dari ${pages}</span>${page < pages ? link(page + 1, 'Berikutnya ›') : ''}</div>`;
}

module.exports = { CSS, JS, badge, layout, bare, publicPage, renderFields, pager, flashHtml, fmtDate };
