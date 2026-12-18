'use strict';
// Tampilan: CSS, JS klien, layout, komponen, render field
const { esc, fmtDate, VERSION } = require('./util');
const { STATUS_LABEL } = require('./forms');
const { ROLE_LABEL, can } = require('./auth');

const CSS = `:root{--bg:#f3f5f8;--card:#fff;--ink:#101c2b;--muted:#5b6878;--line:#e3e8ee;--line2:#cfd7e0;
--pri:#0b5d66;--pri-600:#094c54;--pri-ink:#fff;--pri-soft:#e6f2f3;--ok:#167a4a;--ok-soft:#e4f5ec;--warn:#8a5a06;--warn-soft:#fdf3dc;
--bad:#b42318;--bad-soft:#fdecea;--side:#0e1d2a;--side-ink:#c3cfda;--side-mut:#7f93a6;--side-hov:#17293a;--side-on:#1d3346;
--s1:#257de0;--s2:#f47230;--st-good:#0aac23;--st-warn:#fbb315;--st-serious:#f18a59;--st-critical:#dc3c3d;--st-neutral:#a3adb8;
--grid:#e7e7e7;--axis:#c2c2c2;--r:12px;--sh:0 1px 2px rgba(16,24,40,.04),0 1px 3px rgba(16,24,40,.06);
--font:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}
*{box-sizing:border-box}html,body{margin:0}body{font:14px/1.55 var(--font);color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:var(--pri);text-underline-offset:2px}h1{font-size:22px;line-height:1.25;margin:0;letter-spacing:-.01em;font-weight:700}
h2{font-size:15px;margin:0 0 12px;font-weight:650}h3{font-size:14px;margin:0 0 8px;font-weight:650}
p{margin:0 0 10px}.muted{color:var(--muted)}.small{font-size:12.5px}.mono{font-family:"Cascadia Mono",Consolas,"Courier New",monospace}
.num{text-align:right;font-variant-numeric:tabular-nums}
.shell{display:flex;min-height:100vh}
.side{width:236px;flex:none;background:var(--side);color:var(--side-ink);padding:16px 12px 20px;position:sticky;top:0;height:100vh;overflow:auto;display:flex;flex-direction:column}
.brand{display:flex;gap:10px;align-items:center;padding:4px 8px 14px}.brand .logo{width:34px;height:34px;border-radius:9px;background:linear-gradient(135deg,#14a3a8,#0b5d66);display:grid;place-items:center;color:#fff;font-weight:800;font-size:15px;letter-spacing:.02em;flex:none}
.brand b{display:block;color:#fff;font-size:16px;letter-spacing:.06em}.brand small{display:block;font-size:11.5px;color:var(--side-mut);line-height:1.3}
.office{font-size:12px;color:var(--side-ink);padding:9px 10px;margin:0 0 10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);border-radius:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side a{display:flex;gap:10px;align-items:center;color:var(--side-ink);text-decoration:none;padding:7px 10px;border-radius:8px;margin:1px 0;font-size:13.5px;position:relative}
.side a svg{width:18px;height:18px;flex:none;opacity:.85}.side a span.t{flex:1}
.side a:hover{background:var(--side-hov);color:#fff}.side a.on{background:var(--side-on);color:#fff;font-weight:600}
.side a.on::before{content:"";position:absolute;left:-12px;top:7px;bottom:7px;width:3px;border-radius:0 3px 3px 0;background:#3cc3c8}
.side .grp{font-size:10.5px;text-transform:uppercase;letter-spacing:.1em;color:var(--side-mut);margin:16px 10px 4px;font-weight:600}
.side .count{background:#f5b82e;color:#1a1300;border-radius:20px;font-size:11.5px;font-weight:700;padding:0 7px;line-height:18px}
.side .ver{margin-top:auto;padding:14px 10px 0;font-size:11.5px;color:var(--side-mut)}
.main{flex:1;min-width:0;padding:0 32px 56px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 -32px 22px;padding:16px 32px;background:rgba(255,255,255,.85);backdrop-filter:blur(6px);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20;flex-wrap:wrap}
.who{display:flex;align-items:center;gap:10px;font-size:13px}.who form{display:inline}
.avatar{width:32px;height:32px;border-radius:50%;background:var(--pri-soft);color:var(--pri);display:grid;place-items:center;font-weight:700;font-size:12.5px}
.who .nm{line-height:1.25}.who .nm small{display:block;color:var(--muted);font-size:11.5px}
.page-sub{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:-8px 0 14px;font-size:13px}.page-sub a{text-decoration:none}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px 20px;margin-bottom:16px;box-shadow:var(--sh)}
.card-h{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:12px}.card-h h2,.card-h h3{margin:0}
details.card>summary{cursor:pointer;list-style:none}details.card>summary::-webkit-details-marker{display:none}details.card[open]>summary{margin-bottom:12px}
.card.narrow{max-width:440px;margin:40px auto}.center-page{padding:16px}
.sec-title{margin:22px 0 10px;font-size:16px}
.grid{display:grid;gap:16px;margin-bottom:16px}.grid>.card{margin-bottom:0}.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.g4{grid-template-columns:repeat(4,minmax(0,1fr))}.g5{grid-template-columns:repeat(5,minmax(0,1fr))}
.stat{display:flex;flex-direction:column;gap:2px;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;box-shadow:var(--sh);color:inherit;text-decoration:none;position:relative;overflow:hidden}
.stat::after{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--line2)}
.stat.k-good::after{background:var(--st-good)}.stat.k-warn::after{background:var(--st-warn)}.stat.link:hover{border-color:var(--line2)}
.stat .stat-l{font-size:12.5px;color:var(--muted);font-weight:500}.stat b{font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-.01em}.stat b.stat-sm{font-size:16px;padding:5px 0 3px}
.stat small{font-size:12px;color:var(--muted)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--line2);background:#fff;color:var(--ink);height:36px;padding:0 14px;border-radius:8px;font:inherit;font-size:13.5px;font-weight:500;text-decoration:none;cursor:pointer;white-space:nowrap;box-shadow:0 1px 1px rgba(16,24,40,.04);transition:background .12s,border-color .12s}
.btn:hover{border-color:#aab6c2;background:#fafbfc}.btn:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid #5fb8bd;outline-offset:2px}
.btn.pri{background:var(--pri);border-color:var(--pri);color:var(--pri-ink)}.btn.pri:hover{background:var(--pri-600)}
.btn.bad{color:var(--bad);border-color:#f0c4bf}.btn.bad:hover{background:var(--bad-soft)}.btn.ok{background:var(--ok);border-color:var(--ok);color:#fff}.btn.ok:hover{background:#11633c}
.btn.sm{height:30px;padding:0 10px;font-size:12.5px}.btn.ghost{border-color:transparent;box-shadow:none;background:transparent}
.btn[disabled]{opacity:.5;cursor:not-allowed}.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.flash{padding:10px 14px;border-radius:10px;margin-bottom:16px;border:1px solid}.flash.ok{background:var(--ok-soft);border-color:#b7e1c6;color:#124d2c}
.flash.err{background:var(--bad-soft);border-color:#f5c2bc;color:#7a1a12}.flash.warn{background:var(--warn-soft);border-color:#f0d8a4;color:#5e3d00}
.note-warn{background:var(--warn-soft);border-color:#f0d8a4}.decision{border-color:#9fd0d3;background:linear-gradient(0deg,#fff,#f4fafa)}
table{width:100%;border-collapse:collapse;font-size:13.5px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600;background:#f8fafc;white-space:nowrap}
th.num{text-align:right}tbody tr:hover td{background:#fafcfd}tbody tr:last-child td{border-bottom:0}
tr.void td{color:#8a949e;text-decoration:line-through}tr.void td.keep{text-decoration:none}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:#fff}.tablewrap table{min-width:640px}.card .tablewrap{box-shadow:none}
.badge{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:2px 9px;border-radius:20px;white-space:nowrap;line-height:18px}
.badge::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.75}
.b-baru{background:#fff0e6;color:#a4410f}.b-menunggu{background:var(--warn-soft);color:var(--warn)}.b-tercatat{background:var(--ok-soft);color:var(--ok)}
.b-ditolak{background:#eef1f4;color:#55606b}.b-batal{background:var(--bad-soft);color:var(--bad)}.b-pub{background:var(--pri-soft);color:var(--pri)}.b-int{background:#eef1f4;color:#46525e}
label{display:block;font-weight:600;font-size:13.5px;margin-bottom:5px}.req{color:var(--bad)}
input[type=text],input[type=password],input[type=number],input[type=email],input[type=tel],input[type=date],input[type=time],input[type=month],input[type=datetime-local],select,textarea{
width:100%;font:inherit;height:38px;padding:0 11px;border:1px solid var(--line2);border-radius:8px;background:#fff;color:var(--ink);box-shadow:inset 0 1px 1px rgba(16,24,40,.03)}
textarea{height:auto;min-height:84px;padding:9px 11px;resize:vertical}input:focus,select:focus,textarea:focus{outline:3px solid rgba(11,93,102,.15);outline-offset:0;border-color:var(--pri)}
.field{margin-bottom:16px}.help{font-size:12.5px;color:var(--muted);margin:-2px 0 6px}.err{color:var(--bad);font-size:12.5px;margin-top:4px}
.field.has-err input,.field.has-err select,.field.has-err textarea{border-color:var(--bad)}
.choice{display:flex;align-items:flex-start;gap:10px;font-weight:400;padding:9px 12px;border:1px solid var(--line);border-radius:9px;margin-bottom:6px;cursor:pointer;background:#fff}
.choice input{margin-top:3px;width:16px;height:16px;flex:none;accent-color:var(--pri)}.choice:hover{border-color:var(--line2)}.choice:has(input:checked){border-color:#8cc5c9;background:#f6fbfb}
.checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0 8px}
.scale{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.scale label{font-weight:400}
.scale .pt{display:flex;flex-direction:column;align-items:center;border:1px solid var(--line);border-radius:8px;padding:6px 10px;min-width:44px;cursor:pointer}
.section-h{font-size:15px;margin:24px 0 10px;padding-bottom:6px;border-bottom:2px solid var(--line)}
.row{display:flex;gap:12px;flex-wrap:wrap}.row>*{flex:1;min-width:160px}
.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px}.filters>*{width:auto}.filters input,.filters select{width:auto;min-width:130px}
.periodbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.periodbar .filters{margin:0;align-items:center}.periodbar input{height:32px;min-width:0}
.pills{display:inline-flex;background:#e9edf2;border-radius:9px;padding:3px;gap:2px}.pill{padding:5px 11px;border-radius:7px;font-size:12.5px;color:var(--muted);text-decoration:none;font-weight:500}
.pill:hover{color:var(--ink)}.pill.on{background:#fff;color:var(--ink);box-shadow:var(--sh);font-weight:600}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin-bottom:14px;flex-wrap:wrap}
.tabs a{padding:8px 12px;text-decoration:none;color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px;font-weight:500}.tabs a:hover{color:var(--ink)}.tabs a.on{color:var(--ink);border-color:var(--pri);font-weight:600}
dl.kv{display:grid;grid-template-columns:minmax(140px,220px) 1fr;gap:0;margin:0}dl.kv dt,dl.kv dd{padding:9px 0;border-bottom:1px solid var(--line);margin:0}dl.kv dt{color:var(--muted);font-size:13px}
dl.kv dt:last-of-type,dl.kv dd:last-of-type{border-bottom:0}
.pager{display:flex;gap:6px;align-items:center;margin-top:12px}
.qr{width:160px;height:160px}.qr svg{width:100%;height:100%}
.urlbox{display:flex;gap:8px;align-items:center;background:#f7f9fb;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-family:"Cascadia Mono",Consolas,monospace;font-size:13.5px;word-break:break-all}
.empty{text-align:center;color:var(--muted);padding:30px 10px}
.fcard{border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:10px;background:#fff}
.fcard.sec{background:#f7f9fb}.fhead{display:flex;gap:8px;align-items:center}.fhead select{width:190px;flex:none}.fhead .lbl{flex:1}
.fbody{margin-top:8px;display:grid;gap:8px}.fbody .row>*{min-width:120px}.inline{display:flex;gap:14px;flex-wrap:wrap;font-size:13px}.inline label{font-weight:400;display:flex;gap:6px;align-items:center;margin:0}
.addbar{display:flex;gap:8px;align-items:center;padding:10px;border:1px dashed var(--line2);border-radius:10px}
.preview-num{font-family:"Cascadia Mono",Consolas,monospace;background:var(--pri-soft);color:var(--pri);padding:2px 8px;border-radius:6px}
.guide h2{margin-top:22px}.guide ol,.guide ul{padding-left:20px}.guide li{margin:4px 0}
.logo-prev{max-height:60px;margin-top:6px}
/* Grafik (src/charts.js) */
.chart{display:block;width:100%;height:auto;overflow:visible;font-variant-numeric:tabular-nums}
.chart .grid{stroke:var(--grid);stroke-width:1}.chart .axis{stroke:var(--axis);stroke-width:1}
.chart .tick{font-size:11px;fill:var(--muted)}.chart .val{font-size:11.5px;font-weight:600;fill:var(--ink)}
.chart .hit{fill:transparent}.chart .col:hover path{filter:brightness(.9)}.chart .col:hover .hit{fill:rgba(16,28,43,.04)}
.chart-empty{display:grid;place-items:center;min-height:120px;color:var(--muted);background:repeating-linear-gradient(135deg,#fafbfc 0 8px,#f5f7f9 8px 16px);border-radius:8px;font-size:13px}
.hbars{display:grid;gap:7px}.hb{display:grid;grid-template-columns:minmax(90px,38%) 1fr auto;gap:10px;align-items:center;font-size:13px;padding:2px 0}
.hb-l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hb-t{height:10px;background:#f0f3f6;border-radius:5px;overflow:hidden}
.hb-b{display:block;height:100%;border-radius:5px;min-width:4px}.hb-v{font-variant-numeric:tabular-nums;font-weight:600;min-width:44px;text-align:right}
.hb-v small{font-weight:400;color:var(--muted);margin-left:6px}.hb:hover .hb-b{filter:brightness(.9)}
.seg{display:flex;gap:2px;height:14px;border-radius:5px;overflow:hidden;margin:4px 0 12px}.seg span{min-width:3px}.seg span:hover{filter:brightness(.92)}
.legend{list-style:none;margin:0;padding:0;display:grid;gap:6px;font-size:13px}.legend li{display:flex;align-items:center;gap:8px}
.legend i{width:10px;height:10px;border-radius:3px;flex:none}.legend b{margin-left:auto;font-variant-numeric:tabular-nums}.legend .muted{min-width:48px;text-align:right;font-variant-numeric:tabular-nums}
.tview{margin-top:10px;font-size:13px}.tview summary{cursor:pointer;color:var(--muted);font-size:12.5px}.tview .tablewrap{margin-top:8px;max-height:280px;overflow:auto}.tview table{min-width:0}
.bigavg{margin:0 0 10px}.bigavg b{font-size:26px}
.tip{position:fixed;z-index:100;pointer-events:none;background:#101c2b;color:#fff;font-size:12.5px;padding:6px 9px;border-radius:7px;box-shadow:0 6px 18px rgba(0,0,0,.18);max-width:280px;transform:translate(-50%,calc(-100% - 10px))}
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
@media (max-width:1100px){.g5{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:860px){.shell{display:block}.side{position:static;width:auto;height:auto;padding:10px;display:flex;flex-direction:row;flex-wrap:wrap;gap:2px}
.side .grp,.office,.side .ver{display:none}.brand{width:100%;padding:4px 8px 8px}.side a{padding:6px 10px;font-size:13.5px}.side a.on::before{display:none}
.main{padding:0 16px 40px}.top{margin:0 -16px 16px;padding:12px 16px;position:static}
.g2,.g3,.g4,.g5{grid-template-columns:1fr 1fr}dl.kv{grid-template-columns:1fr}dl.kv dt{border:0;padding-bottom:0}.fhead{flex-wrap:wrap}.fhead select{width:100%}}
@media print{.side,.top .who,.noprint,.actions,.tview,.tip{display:none!important}.main{padding:0}.top{position:static;margin:0 0 12px;padding:0;border:0;background:none}.card,.stat{box-shadow:none;break-inside:avoid}body{background:#fff}}
/* Halaman publik (HP) */
.pub{max-width:640px;margin:0 auto;padding:18px 14px 40px}.pub-head{text-align:center;margin:8px 0 18px}
.pub-head .org{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.pub-head img{max-height:56px;margin-bottom:6px}
.pub .card{padding:18px 16px}.pub .btn.pri{width:100%;justify-content:center;padding:13px;font-size:16px}
.regcode{font-family:Consolas,monospace;font-size:30px;font-weight:800;letter-spacing:.04em;text-align:center;padding:16px;border:2px dashed var(--pri);border-radius:12px;margin:14px 0;background:var(--pri-soft)}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
/* Add-on Penawaran */
.addon{display:flex;gap:14px;justify-content:space-between;align-items:center;padding:12px 0;border-top:1px solid var(--line)}.addon:first-of-type{border-top:0}
.chips{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 8px}.chip{font:12px "Cascadia Mono",Consolas,monospace;background:var(--pri-soft);color:var(--pri);border:1px solid #c8e0e2;border-radius:6px;padding:2px 7px;cursor:pointer}
.chip:hover{background:#d3eaec}
textarea.letter-text{font:13px/1.55 "Cascadia Mono",Consolas,monospace;tab-size:16;-moz-tab-size:16;white-space:pre}
table.rep td{padding:5px 6px;vertical-align:middle}table.rep input,table.rep select{min-width:0}table.rep td.lt{white-space:nowrap;font-variant-numeric:tabular-nums}
.radios{display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:12px}.radios label,label.check{display:inline-flex;gap:7px;align-items:center;font-weight:500;cursor:pointer}
.sgchecks{display:flex;flex-direction:column;gap:8px;align-items:flex-start}.sgchecks label.check{display:flex}
.sigprev-wrap{border:1px dashed var(--line2);border-radius:10px;padding:12px;background:#fafbfc}
.sigprev{display:flex;justify-content:space-between;gap:10px;margin:6px 0}.sigprev.one{justify-content:flex-end}.sigprev.mid{justify-content:center}
.sigbox{width:44%;min-height:62px;border:1px solid var(--line2);background:#fff;border-radius:8px;padding:7px 9px;text-align:center;display:flex;flex-direction:column;justify-content:center;font-size:12.5px;line-height:1.3}
.sigbox span{color:var(--muted)}.sigbox small{color:var(--pri);font-weight:600}
.signer-row{display:grid;grid-template-columns:1.3fr 1.3fr 64px 1.2fr 1.2fr 90px 104px auto;gap:6px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.signer-row.head{border-top:0;padding-top:0;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
.signer-row.off input,.signer-row.off select{opacity:.6}.signer-row>*{min-width:0}
@media(max-width:1100px){.signer-row{grid-template-columns:1fr 1fr 64px}.signer-row.head{display:none}}
a.card.pick{display:block;text-decoration:none;color:inherit;transition:border-color .15s}a.card.pick:hover{border-color:var(--pri)}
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

  // Form editor: daftar penyetuju hanya tampil bila "Butuh persetujuan" dipilih
  var apr = document.querySelectorAll('[data-approval]');
  function aprToggle(){ var on = false; apr.forEach(function(r){ if (r.checked && r.value === '1') on = true; });
    document.querySelectorAll('.approval-only').forEach(function(el){ el.hidden = !on; }); }
  if (apr.length) { apr.forEach(function(r){ r.addEventListener('change', aprToggle); }); aprToggle(); }

  // Tooltip grafik: elemen ber-atribut data-tip
  var tip = null;
  function tipShow(e){
    var t = e.target.closest && e.target.closest('[data-tip]');
    if (!t) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; document.body.appendChild(tip); }
    tip.textContent = t.getAttribute('data-tip'); tip.hidden = false;
    var half = tip.offsetWidth / 2 + 8;
    tip.style.left = Math.min(Math.max(e.clientX, half), window.innerWidth - half) + 'px'; tip.style.top = e.clientY + 'px';
  }
  document.addEventListener('mousemove', tipShow);
  document.addEventListener('mouseleave', function(){ if (tip) tip.hidden = true; });

  // ---------------- Add-on Penawaran ----------------
  // Gambar -> data URL ke input tersembunyi (kop, ttd)
  document.querySelectorAll('input[type=file][data-dataurl]').forEach(function(inp){
    var id = inp.getAttribute('data-dataurl'), max = (Number(inp.getAttribute('data-max')) || 900) * 1024;
    inp.addEventListener('change', function(){
      var f = inp.files[0]; if (!f) return;
      if (f.size > max) { alert('Gambar maksimal ' + Math.round(max/1024) + ' KB. Kecilkan dulu ukurannya.'); inp.value=''; return; }
      var r = new FileReader();
      r.onload = function(){ document.getElementById(id).value = r.result; var c = document.getElementById(id+'_clear'); if (c) c.value='';
        var p = document.getElementById(id+'_prev'); if (p) { p.src = r.result; p.hidden = false; } };
      r.readAsDataURL(f);
    });
  });
  document.querySelectorAll('[data-clear-img]').forEach(function(b){ b.addEventListener('click', function(){
    var id = b.getAttribute('data-clear-img');
    document.getElementById(id).value=''; var c = document.getElementById(id+'_clear'); if (c) c.value='1';
    var p = document.getElementById(id+'_prev'); if (p) p.hidden = true;
    var f = document.querySelector('input[data-dataurl="'+id+'"]'); if (f) f.value='';
  }); });
  // Baris berulang (isian format, barang/jasa)
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('[data-add-row]');
    if (a) { var id = a.getAttribute('data-add-row'), tb = document.getElementById(id), tp = document.getElementById(id+'_tpl');
      if (tb && tp) { tb.appendChild(tp.content.cloneNode(true)); var last = tb.lastElementChild; var i = last && last.querySelector('input'); if (i) i.focus(); qcalc(); } }
    var d = e.target.closest && e.target.closest('[data-del-row]');
    if (d) { var tr = d.closest('tr'); if (tr) tr.remove(); qcalc(); }
    var ins = e.target.closest && e.target.closest('[data-insert]');
    if (ins) { var ta = document.getElementById(ins.getAttribute('data-target')); if (ta) { var t = ins.getAttribute('data-insert'), s = ta.selectionStart, en = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + t + ta.value.slice(en); ta.focus(); ta.selectionStart = ta.selectionEnd = s + t.length; } }
  });
  // Tab di isi surat = karakter Tab (rata kolom)
  document.querySelectorAll('textarea[data-tabs]').forEach(function(ta){ ta.addEventListener('keydown', function(e){
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); var s = ta.selectionStart; ta.value = ta.value.slice(0, s) + '\t' + ta.value.slice(ta.selectionEnd); ta.selectionStart = ta.selectionEnd = s + 1;
  }); });
  // Jenis kop
  var km = document.querySelectorAll('[data-kopmode]');
  function kopToggle(){ var v = 'kantor'; km.forEach(function(r){ if (r.checked) v = r.value; });
    document.querySelectorAll('.kop-teks').forEach(function(el){ el.hidden = v !== 'teks'; });
    document.querySelectorAll('.kop-gambar').forEach(function(el){ el.hidden = v !== 'gambar'; });
    document.querySelectorAll('.kop-kantor').forEach(function(el){ el.hidden = v !== 'kantor'; }); }
  if (km.length) { km.forEach(function(r){ r.addEventListener('change', kopToggle); }); kopToggle(); }
  // Hitung total barang/jasa
  function rp(n){ return 'Rp ' + Math.round(n).toLocaleString('id-ID'); }
  function qcalc(){
    var t = document.getElementById('qi'); if (!t) return;
    var sub = 0;
    t.querySelectorAll('#qi_rows tr').forEach(function(tr){
      var q = parseFloat((tr.querySelector('[name=it_qty]')||{}).value) || 0, p = parseFloat((tr.querySelector('[name=it_price]')||{}).value) || 0;
      var lt = Math.round(q * p); sub += lt; var c = tr.querySelector('.lt'); if (c) c.textContent = lt ? rp(lt) : '';
    });
    var tax = Math.round(sub * (parseFloat(t.getAttribute('data-tax')) || 0) / 100);
    var a = document.getElementById('qi_sub'), b = document.getElementById('qi_tax'), z = document.getElementById('qi_total');
    if (a) a.textContent = rp(sub); if (b) b.textContent = rp(tax); if (z) z.textContent = rp(sub + tax);
  }
  document.addEventListener('input', function(e){ if (e.target.closest && e.target.closest('#qi')) qcalc(); if (e.target.closest && e.target.closest('#sg_table')) sgPreview(); });
  qcalc();
  // Pratinjau posisi tanda tangan: level terendah kanan atas, lalu kiri atas, kanan bawah, kiri bawah; ganjil -> tertinggi di tengah
  function sgBox(s){ var d = document.createElement('div'); d.className = 'sigbox';
    if (s) { var b = document.createElement('b'); b.textContent = s.name; var sp = document.createElement('span'); sp.textContent = s.title;
      var sm = document.createElement('small'); sm.textContent = 'level ' + s.level; d.appendChild(b); d.appendChild(sp); d.appendChild(sm); }
    else d.style.visibility = 'hidden';
    return d; }
  function sgPreview(){
    var out = document.getElementById('sg_preview'); if (!out) return;
    var list = [];
    document.querySelectorAll('#sg_table tbody tr').forEach(function(tr, i){
      var cb = tr.querySelector('[data-sg]'); if (!cb || !cb.checked) return;
      list.push({ i: i, name: tr.querySelector('[data-sg-name]').textContent, title: tr.querySelector('[data-sg-title]').textContent,
        level: parseInt(tr.querySelector('[data-sg-level]').value, 10) || 1 });
    });
    list.sort(function(a, b){ return (a.level - b.level) || (a.i - b.i); });
    out.textContent = '';
    if (!list.length) { out.textContent = 'Belum ada yang dipilih.'; return; }
    function row(cls, kids){ var r = document.createElement('div'); r.className = 'sigprev' + (cls ? ' ' + cls : ''); kids.forEach(function(k){ r.appendChild(k); }); out.appendChild(r); }
    if (list.length === 1) { row('one', [sgBox(list[0])]); return; }
    for (var k = 0; k < list.length; k += 2) {
      if (k + 1 < list.length) row('', [sgBox(list[k+1]), sgBox(list[k])]); else row('mid', [sgBox(list[k])]);
    }
  }
  document.addEventListener('change', function(e){ if (e.target.closest && e.target.closest('#sg_table')) sgPreview(); });
  sgPreview();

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

// Ikon garis 24x24 (dibuat sendiri, tanpa library)
const ICON = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  inbox: 'M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1 3h6l1-3h5',
  approvals: 'M9 12l2 2 4-4M12 3l7 3v6c0 4.2-3 7.4-7 9-4-1.6-7-4.8-7-9V6z',
  chat: 'M4 5h16v11H9l-5 4z',
  data: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  forms: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  rekap: 'M4 20V11M10 20V5M16 20v-7M3 20h18',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.5M22 21c0-3-1.7-5-5-5.6',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  backup: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  audit: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  akses: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  panduan: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  penawaran: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h5M15.5 15.5l1.5 1.5 3-3',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function layout(ctx, { title, active = '', body, inbox = 0, chat = 0, office = '', approvals = null, addons = {} }) {
  const u = ctx.user;
  const nav = (href, label, key, extra = '') =>
    `<a href="${href}" class="${active === key ? 'on' : ''}">${icon(key)}<span class="t">${label}</span>${extra}</a>`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — SIPA</title><link rel="stylesheet" href="/assets/app.css"></head><body>
<div class="shell"><nav class="side">
<div class="brand"><span class="logo">S</span><div><b>SIPA</b><small>Sistem Pencatatan</small></div></div>
${office ? `<div class="office" title="${esc(office)}">${esc(office)}</div>` : ''}
${nav('/', 'Beranda', 'home')}
${nav('/inbox', 'Kotak Masuk', 'inbox', inbox ? `<span class="count">${inbox}</span>` : '')}
${approvals != null ? nav('/persetujuan', 'Persetujuan', 'approvals', approvals ? `<span class="count" data-approvals>${approvals}</span>` : '') : ''}
${nav('/chat', 'Chat', 'chat', `<span class="count" data-chat-total${chat ? '' : ' hidden'}>${chat}</span>`)}
${nav('/data', 'Semua Data', 'data')}
${nav('/forms', 'Form &amp; Layanan', 'forms')}
${addons.penawaran ? nav('/penawaran', 'Penawaran', 'penawaran') : ''}
${nav('/rekap', 'Rekap &amp; Laporan', 'rekap')}
<div class="grp">Kelola</div>
${can(u, 'admin') ? nav('/users', 'Pengguna', 'users') : ''}
${can(u, 'admin') ? nav('/settings', 'Pengaturan', 'settings') : ''}
${can(u, 'admin') ? nav('/backup', 'Backup', 'backup') : ''}
${can(u, 'admin') ? nav('/audit', 'Log Aktivitas', 'audit') : ''}
${nav('/akses', 'Cara Akses', 'akses')}
${nav('/panduan', 'Panduan', 'panduan')}
${nav('/account', 'Akun Saya', 'account')}
<div class="ver">SIPA ${VERSION}</div>
</nav><main class="main">
<div class="top"><h1>${esc(title)}</h1>
<div class="who"><span class="avatar" aria-hidden="true">${esc(initials(u.name))}</span><span class="nm">${esc(u.name)}<small>${esc(ROLE_LABEL[u.role])}</small></span>
<form method="post" action="/logout"><button class="btn sm ghost" type="submit" title="Keluar">${icon('logout').replace('<svg', '<svg width="16" height="16"')} Keluar</button></form></div></div>
${flashHtml(ctx.flash)}
${body}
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
