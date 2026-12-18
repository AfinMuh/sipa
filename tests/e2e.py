# Uji end-to-end SIPA (Playwright, Python)
#
# Cara mudah: `npm test` (tests/run.mjs menyalakan server data bersih di port 3100/3101,
# menjalankan file ini, lalu mematikan server). Uji exe: `npm run test:exe`.
#
# Manual: jalankan server dengan DATA BERSIH dulu (uji ini menjalankan setup awal):
#   rm -rf /tmp/sipa-e2e && SIPA_HOME=/tmp/sipa-e2e SIPA_BACKUP_DIR=/tmp/sipa-e2e/backup ./dist/sipa-linux --startup &
# Lalu:
#   pip install playwright openpyxl && python -m playwright install chromium
#   python tests/e2e.py          (port lain: SIPA_PORT / SIPA_PUBLIC_PORT)
# Hasil: "Hasil: N lulus, 0 gagal". Screenshot tersimpan di tests/shots/.
import json, re, sys, os, threading, urllib.request, urllib.parse, zipfile, io, http.cookiejar
from playwright.sync_api import sync_playwright

S = 'http://localhost:' + os.environ.get('SIPA_PORT', '3000')
P = 'http://localhost:' + os.environ.get('SIPA_PUBLIC_PORT', '3001')
OUT = os.path.dirname(os.path.abspath(__file__)) + '/shots'
os.makedirs(OUT, exist_ok=True)
ok = 0
bad = 0

def check(name, cond, extra=''):
    global ok, bad
    if cond:
        ok += 1; print('  ✓', name, extra)
    else:
        bad += 1; print('  ✗', name, extra)

def shot(page, name, full=True):
    page.screenshot(path=f'{OUT}/{name}.png', full_page=full)

with sync_playwright() as pw:
    try:
        browser = pw.chromium.launch()
    except Exception:
        browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 860})
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))

    print('\n[1] Setup awal')
    page.goto(S + '/')
    check('diarahkan ke /setup', page.url.endswith('/setup'))
    page.fill('[name=office_name]', 'Kantor Uji Coba')
    page.fill('[name=office_address]', 'Jl. Contoh No. 1, Bantul')
    page.fill('[name=name]', 'Admin Uji')
    page.fill('[name=username]', 'admin')
    page.fill('[name=password]', 'rahasia123')
    page.fill('[name=password2]', 'rahasia123')
    shot(page, '01-setup')
    page.click('button[type=submit]')
    check('masuk beranda setelah setup', page.url.rstrip('/') == S, page.url)
    check('flash setup tampil', 'Setup selesai' in page.content())
    shot(page, '02-beranda-kosong')

    print('\n[2] Pengaturan WiFi')
    page.goto(S + '/settings')
    page.fill('[name=wifi_ssid]', 'Kantor-Tamu')
    page.fill('[name=wifi_password]', 'tamu2026')
    page.click('button[type=submit]:has-text("Simpan pengaturan")')
    check('pengaturan disimpan', 'Pengaturan disimpan' in page.content())

    print('\n[3] Buat form publik dari template')
    page.goto(S + '/forms/new')
    shot(page, '03-pilih-template')
    page.click('text=Pendaftaran Layanan (publik)')
    page.wait_for_selector('#builder .fcard')
    n_cards = page.locator('#builder .fcard').count()
    check('builder memuat field template', n_cards == 8, f'({n_cards} field)')
    # tambah field skala
    page.select_option('#add_type', 'scale')
    page.click('#add_btn')
    page.locator('#builder .lbl').last.fill('Kemudahan mengisi')
    check('preview nomor tampil', 'LYN/0001/' in page.inner_text('#num_preview'), page.inner_text('#num_preview'))
    shot(page, '04-form-builder')
    page.click('button:has-text("Simpan form")')
    check('form tersimpan', 'dibuat' in page.content(), page.url)
    pub_form_url = page.url
    form_id = re.search(r'/forms/(\d+)', pub_form_url).group(1)

    print('\n[4] Buat form internal (Surat Keluar)')
    page.goto(S + '/forms/new?template=suratkeluar')
    page.wait_for_selector('#builder .fcard')
    page.click('button:has-text("Simpan form")')
    sk_id = re.search(r'/forms/(\d+)', page.url).group(1)
    page.goto(S + f'/forms/{sk_id}/input')
    page.click('button:has-text("Simpan")')
    check('validasi wajib diisi (input petugas)', 'Wajib diisi' in page.content())
    page.fill('[name=a_f1]', '2026-12-16')
    page.fill('[name=a_f2]', 'Dinas Pendidikan')
    page.fill('[name=a_f3]', 'Undangan rapat koordinasi')
    page.select_option('[name=a_f4]', 'Penting')
    page.fill('[name=a_f5]', '2')
    page.click('button:has-text("Simpan")')
    txt = page.content()
    m = re.search(r'Tersimpan dengan nomor ([^.<]+)', txt)
    check('nomor resmi keluar', bool(m) and m.group(1).startswith('001/SK/'), m.group(1) if m else '')
    first_sk = page.url
    shot(page, '05-detail-tercatat')

    cookies = {c['name']: c['value'] for c in ctx.cookies()}
    sess = cookies['sipa_s']

    print('\n[5] Uji serentak: 25 petugas simpan bersamaan')
    def post(path, data, cookie=sess, origin=None):
        body = urllib.parse.urlencode(data, doseq=True).encode()
        req = urllib.request.Request(S + path, data=body, method='POST')
        req.add_header('Content-Type', 'application/x-www-form-urlencoded')
        req.add_header('Cookie', f'sipa_s={cookie}')
        if origin: req.add_header('Origin', origin)
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        opener = urllib.request.build_opener(NoRedirect)
        try:
            r = opener.open(req, timeout=20)
            return r.status, r.headers.get('Location')
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get('Location')
    results = []
    def worker(i):
        results.append(post(f'/forms/{sk_id}/input', {'a_f1': '2026-12-16', 'a_f2': f'Tujuan {i}', 'a_f3': f'Perihal {i}'}))
    ts = [threading.Thread(target=worker, args=(i,)) for i in range(25)]
    [t.start() for t in ts]; [t.join() for t in ts]
    check('25 simpan serentak sukses', all(s == 303 and '/records/' in (l or '') for s, l in results), str(set(s for s, _ in results)))
    # cek nomor unik via halaman data
    page.goto(S + f'/data?form={sk_id}')
    nums = re.findall(r'(\d{3})/SK/', page.content())
    check('26 nomor unik & berurutan 001–026', sorted(set(nums)) == [f'{i:03d}' for i in range(1, 27)], f'({len(set(nums))} unik)')

    print('\n[6] Form publik dari HP')
    mctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = mctx.new_page()
    mp.on('pageerror', lambda e: errors.append(str(e)))
    mp.goto(P + '/')
    check('daftar form publik', 'Pendaftaran Layanan' in mp.content())
    shot(mp, '06-hp-daftar-form')
    mp.click('text=Pendaftaran Layanan')
    shot(mp, '07-hp-form')
    mp.click('button:has-text("Kirim")')
    c = mp.content()
    check('error tampil saat kosong', 'Periksa kembali' in c or 'persetujuan' in c)
    mp.check('[name=_consent]')
    mp.click('button:has-text("Kirim")')
    check('field wajib ditandai', mp.locator('.field.has-err').count() >= 3, f'({mp.locator(".field.has-err").count()} field)')
    shot(mp, '08-hp-error')
    mp.fill('[name=a_f2]', 'Budi Santoso')
    mp.fill('[name=a_f3]', '+62 812-3456-7890')
    mp.fill('[name=a_f4]', 'Jl. Melati 5')
    mp.check('[name=a_f6][value=Legalisir]')
    mp.check('[name=a_f7][value=KTP]')
    mp.check('[name=a_f7][value="Pas foto"]')
    mp.check('[name=a_f9][value="5"]')
    if not mp.is_checked('[name=_consent]'): mp.check('[name=_consent]')
    mp.click('button:has-text("Kirim")')
    code = mp.inner_text('.regcode') if mp.locator('.regcode').count() else ''
    check('kode pendaftaran tampil', code.startswith('REG-'), code)
    shot(mp, '09-hp-sukses')
    # perangkat lain tidak bisa melihat kode
    other = browser.new_context().new_page()
    other.goto(mp.url)
    check('kode tidak tampil di perangkat lain', other.locator('.regcode').count() == 0)

    print('\n[7] Kotak masuk & proses')
    page.goto(S + '/')
    check('badge kotak masuk = 1', page.locator('.side a[href="/inbox"] .count').inner_text().strip() == '1')
    shot(page, '10-beranda')
    page.goto(S + '/inbox')
    page.click(f'text={code}')
    shot(page, '11-detail-baru')
    page.fill('[name=note]', 'Berkas lengkap')
    page.click('button:has-text("Proses")')
    txt = page.content()
    mm = re.search(r'Nomor resmi: ([^<]+)', txt)
    check('isian publik diproses → nomor LYN', bool(mm) and mm.group(1).startswith('LYN/0001/'), mm.group(1) if mm else '')
    rec_url = page.url

    print('\n[8] Ubah & batalkan')
    page.goto(rec_url + '/edit')
    page.fill('[name=a_f2]', 'Budi Santoso, S.Kom')
    page.click('button:has-text("Simpan perubahan")')
    check('edit tercatat', '1 isian diubah' in page.content())
    check('riwayat menampilkan perubahan', 'Budi Santoso → Budi Santoso, S.Kom' in page.content())
    page.goto(first_sk)
    page.once('dialog', lambda d: d.accept())
    page.fill('form[action$="/void"] [name=reason]', 'Salah tujuan surat')
    page.click('button:has-text("Batalkan")')
    check('data dibatalkan, nomor tetap', 'dibatalkan' in page.content() and '001/SK/' in page.content())
    shot(page, '12-detail-batal')
    st, _ = post(first_sk.replace(S, '') + '/void', {'reason': 'x'})
    check('batal kedua kali ditolak', st == 303)

    print('\n[9] Export Excel')
    req = urllib.request.Request(S + f'/forms/{sk_id}/export', headers={'Cookie': f'sipa_s={sess}'})
    data = urllib.request.urlopen(req).read()
    z = zipfile.ZipFile(io.BytesIO(data))
    check('xlsx valid (zip + sheet)', 'xl/worksheets/sheet1.xml' in z.namelist())
    try:
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(data))
        ws = wb.active
        check('xlsx dibaca openpyxl: 26 baris data', ws.max_row == 27, f'(max_row {ws.max_row})')
        check('header benar', ws['A1'].value == 'Nomor Resmi' and ws['D1'].value == 'Status')
    except ImportError:
        print('  (openpyxl tidak ada)')
    req = urllib.request.Request(S + '/rekap/export', headers={'Cookie': f'sipa_s={sess}'})
    z2 = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(req).read()))
    check('rekap xlsx 3 sheet', len([n for n in z2.namelist() if n.startswith('xl/worksheets/')]) == 3)

    print('\n[10] Poster QR A4')
    page.goto(S + f'/forms/{form_id}/poster')
    page.emulate_media(media='print')
    page.pdf(path=f'{OUT}/poster.pdf', format='A4', print_background=True)
    page.emulate_media(media='screen')
    shot(page, '13-poster')
    check('poster berisi judul & 2 QR', 'Pendaftaran Layanan' in page.content() and page.locator('.qr svg').count() == 2)

    print('\n[11] Ringkasan, rekap, akses, panduan')
    for path, name, needle in [(f'/forms/{form_id}/ringkasan', '14-ringkasan', 'Dokumen yang dibawa'), ('/rekap', '15-rekap', 'Per form'),
                               ('/akses', '16-akses', 'Untuk petugas'), ('/panduan', '17-panduan', 'Mulai cepat'), (f'/forms/{sk_id}', '18-daftar-form', 'Tercatat'),
                               ('/forms', '19-daftar-semua-form', 'Cetak QR'), ('/audit', '20-audit', 'record.void'), ('/backup', '21-backup', 'Backup otomatis')]:
        page.goto(S + path)
        check(f'halaman {path}', needle in page.content())
        shot(page, name)
    if os.environ.get('SIPA_BACKUP_DIR'):
        page.goto(S + '/panduan')
        check('panduan menyebut folder backup yang sebenarnya', os.environ['SIPA_BACKUP_DIR'] in page.inner_text('body'))
    page.goto(rec_url + '/print')
    shot(page, '22-bukti')

    print('\n[11b] Teks cetak bisa diubah')
    page.goto(S + f'/forms/{form_id}/poster')
    check('poster: teks bawaan tampil', 'Cara mengisi' in page.content() and 'matikan data seluler' in page.content())
    page.goto(S + '/settings/teks-cetak')
    page.fill('[name=poster_footer]', 'Hubungi **loket 3** bila ada kendala.')
    page.fill('[name=slip_sign_label]', 'Kepala Seksi,')
    page.fill('[name=slip_sign_name]', 'Drs. Bambang')
    check('bawaan kantor tidak punya kolom judul (per form saja)', page.locator('[name=poster_title]').count() == 0)
    page.click('form[action="/settings/teks-cetak"] button[type=submit]')
    check('teks bawaan kantor disimpan', 'Teks cetak disimpan' in page.content())
    page.goto(S + f'/forms/{form_id}')
    page.click('a[href$="/teks-cetak"]')
    check('halaman teks cetak per form', page.locator('[name=poster_title]').count() == 1
          and page.get_attribute('[name=poster_footer]', 'placeholder').startswith('Hubungi'))
    page.fill('[name=poster_title]', 'Daftar Layanan Cepat')
    page.fill('[name=poster_subtitle]', '-')
    page.fill('[name=poster_steps_heading]', 'Langkah Mudah')
    page.fill('[name=poster_steps_wifi]', 'Sambungkan **WiFi Tamu**\nBuka formulir\nTunggu dipanggil <script>x</script>')
    page.click('form[action$="/teks-cetak"] button[type=submit]')
    page.goto(S + f'/forms/{form_id}/poster')
    body = page.inner_text('body'); html = page.content()
    check('poster: judul, langkah & catatan kaki kustom', 'Daftar Layanan Cepat' in html and 'Langkah Mudah' in html
          and '<b>WiFi Tamu</b>' in html and page.locator('.steps li').count() == 3 and '<b>loket 3</b>' in html)
    check('poster: "-" menyembunyikan deskripsi', page.locator('.title p').count() == 0)
    check('poster: teks kustom di-escape', '<script>x' not in html and page.locator('.steps script').count() == 0)
    check('poster: tombol Ubah teks cetak', page.locator('.toolbar a[href$="/teks-cetak"]').count() == 1)
    shot(page, '13b-poster-kustom')
    page.goto(rec_url + '/print')
    body = page.inner_text('body')
    check('bukti: tanda tangan dari bawaan kantor', 'Kepala Seksi,' in body and 'Drs. Bambang' in body)
    sk_txt = S + f'/forms/{sk_id}/teks-cetak'
    page.goto(sk_txt)
    check('form internal: hanya bagian bukti', page.locator('[name=poster_title]').count() == 0 and page.locator('[name=slip_title]').count() == 1)

    print('\n[12] Pengguna & peran')
    page.goto(S + '/users')
    page.fill('form[action="/users"] [name=name]', 'Sari Operator')
    page.fill('form[action="/users"] [name=username]', 'sari')
    page.fill('form[action="/users"] [name=password]', 'sari1234')
    page.select_option('form[action="/users"] [name=role]', 'operator')
    page.click('form[action="/users"] button')
    check('operator ditambah', 'ditambahkan' in page.content())
    octx = browser.new_context()
    op = octx.new_page()
    op.goto(S + '/login')
    op.fill('[name=username]', 'sari'); op.fill('[name=password]', 'sari1234'); op.click('button[type=submit]')
    check('operator login', op.url.rstrip('/') == S)
    r = op.goto(S + '/users')
    check('operator tidak bisa buka Pengguna (403)', r.status == 403)
    check('menu admin tersembunyi untuk operator', op.locator('.side a[href="/users"]').count() == 0)
    r = op.goto(S + f'/forms/{form_id}/teks-cetak')
    check('operator tidak bisa mengubah teks cetak (403)', r.status == 403)

    print('\n[13] Keamanan')
    lctx = browser.new_context(); lp = lctx.new_page()
    for i in range(5):
        lp.goto(S + '/login'); lp.fill('[name=username]', 'sari'); lp.fill('[name=password]', 'salah'); lp.click('button[type=submit]')
    lp.goto(S + '/login'); lp.fill('[name=username]', 'sari'); lp.fill('[name=password]', 'sari1234'); lp.click('button[type=submit]')
    check('login dikunci setelah 5x salah', 'Terlalu banyak percobaan' in lp.content())
    st, _ = post(f'/forms/{sk_id}/input', {'a_f1': '2026-12-16', 'a_f2': 'x', 'a_f3': 'y'}, origin='http://evil.example')
    check('POST dari situs lain ditolak (CSRF)', st == 403)
    r = mp.request.get(P + '/users')
    check('port publik tidak membuka halaman admin', r.status == 404)
    r = mp.request.get(P + '/forms/1')
    check('port publik tidak membuka data', r.status == 404)
    def ping_on(host):
        try:
            with urllib.request.urlopen(f"http://{host}:{os.environ.get('SIPA_PORT', '3000')}/_sipa/ping", timeout=3) as rr:
                return json.loads(rr.read()).get('app') == 'SIPA'
        except Exception:
            return False
    check('server menjawab di IPv4 & IPv6 (localhost = ::1 di Windows)', ping_on('127.0.0.1') and ping_on('[::1]'))
    # spam: 5 isian / 10 menit dari HP yang sama
    statuses = []
    for i in range(6):
        mp.goto(P + '/f/pendaftaran-layanan')
        mp.fill('[name=a_f2]', f'Spam {i}'); mp.fill('[name=a_f3]', '081200000000'); mp.check('[name=a_f6][value=Konsultasi]'); mp.check('[name=_consent]')
        mp.click('button:has-text("Kirim")')
        statuses.append('Terlalu banyak' in mp.content())
    check('rate limit per HP aktif', statuses[-1] and not statuses[3], str(statuses))
    mp.goto(P + '/f/pendaftaran-layanan')
    mp.evaluate("document.querySelector('[name=website]').value='http://spam'")
    mp.fill('[name=a_f2]', 'Bot'); mp.fill('[name=a_f3]', '081200000001'); mp.check('[name=a_f6][value=Konsultasi]'); mp.check('[name=_consent]')
    mp.click('button:has-text("Kirim")')
    check('honeypot menolak bot', 'Isian ditolak' in mp.content() or 'Terlalu banyak' in mp.content())

    print('\n[14] Backup & restore')
    page.goto(S + '/backup')
    page.click('button:has-text("Backup sekarang")')
    check('backup manual dibuat', 'Backup dibuat' in page.content())
    # buat data baru, lalu restore -> data baru hilang
    st, loc = post(f'/forms/{sk_id}/input', {'a_f1': '2026-12-16', 'a_f2': 'SETELAH BACKUP', 'a_f3': 'z'})
    page.goto(S + '/backup')
    page.once('dialog', lambda d: d.accept())
    page.locator('form[action="/backup/restore"] button').nth(0).click()
    check('restore → kembali ke login', '/login' in page.url and 'dikembalikan' in page.content())
    page.fill('[name=username]', 'admin'); page.fill('[name=password]', 'rahasia123'); page.click('button[type=submit]')
    page.goto(S + '/data?q=SETELAH')
    check('data setelah backup tidak ada lagi', '0 data' in page.content())
    page.goto(S + '/data')
    check('data sebelum backup masih ada', 'Budi Santoso' in page.content() or 'LYN/0001' in page.content())

    print('\n[14b] Chat antar petugas')
    import time
    page.goto(S + '/chat')
    check('chat terbuka di "Semua Petugas"', page.url.endswith('/chat/1') and 'Semua Petugas' in page.content())
    page.fill('#chat-form textarea', 'Selamat pagi semua, rapat jam 9.')
    page.press('#chat-form textarea', 'Enter')
    page.wait_for_selector('.msg.me:has-text("rapat jam 9")', timeout=5000)
    check('kirim dengan Enter tanpa reload', page.url.endswith('/chat/1') and page.input_value('#chat-form textarea') == '')
    # operator baru (akun "sari" sedang terkunci oleh uji keamanan [13])
    page.goto(S + '/users')
    page.fill('form[action="/users"] [name=name]', 'Dewi Operator')
    page.fill('form[action="/users"] [name=username]', 'dewi')
    page.fill('form[action="/users"] [name=password]', 'dewi1234')
    page.select_option('form[action="/users"] [name=role]', 'operator')
    page.click('form[action="/users"] button')
    page.goto(S + '/chat/1')
    op = browser.new_context().new_page()
    op.on('pageerror', lambda e: errors.append(str(e)))
    op.goto(S + '/login')
    op.fill('[name=username]', 'dewi'); op.fill('[name=password]', 'dewi1234'); op.click('button[type=submit]')
    check('badge Chat operator = 1 belum dibaca', op.locator('[data-chat-total]').inner_text().strip() == '1')
    op.goto(S + '/chat/1')
    check('operator melihat pesan grup Semua Petugas', 'rapat jam 9' in op.content())
    check('badge hilang setelah dibaca', op.locator('[data-chat-total]').is_hidden())
    # pesan langsung operator -> admin
    op.select_option('form[action="/chat/dm"] [name=user_id]', label='Admin Uji (Admin)')
    op.click('form[action="/chat/dm"] button')
    dm_url = op.url
    check('ruang pesan langsung dibuat', '/chat/' in dm_url and dm_url.rstrip('/').split('/')[-1] not in ('1', 'chat') and 'Pesan langsung' in op.content())
    op.fill('#chat-form textarea', 'Halo admin, formulir KTP habis.')
    op.click('#chat-form button')
    op.wait_for_selector('.msg.me:has-text("formulir KTP")', timeout=5000)
    # admin masih di /chat/1: badge menu terisi lewat polling (tiap 3 detik).
    # (wait_for_function tidak bisa dipakai: CSP halaman melarang eval)
    ok_badge, why = False, ''
    for _ in range(40):
        if page.locator('[data-chat-total]').inner_text().strip() == '1': ok_badge = True; break
        time.sleep(0.25)
    if not ok_badge: why = page.locator('[data-chat-total]').inner_text()
    check('admin menerima notifikasi tanpa reload (polling)', ok_badge, why)
    page.goto(S + '/chat')
    check('/chat membuka percakapan terbaru (DM)', page.url == dm_url and 'formulir KTP' in page.content())
    page.fill('#chat-form textarea', 'Baik, saya cetak sekarang.')
    page.press('#chat-form textarea', 'Enter')
    try:
        op.wait_for_selector('.msg:not(.me):has-text("saya cetak sekarang")', timeout=8000)
        ok_live = True
    except Exception:
        ok_live = False
    check('balasan muncul di layar operator tanpa reload', ok_live)
    # isi pesan di-escape (bukan HTML)
    page.fill('#chat-form textarea', '<b>tebal</b><img src=x onerror=alert(1)>')
    page.press('#chat-form textarea', 'Enter')
    page.wait_for_selector('.msg.me:has-text("<b>tebal</b>")', timeout=5000)
    page.reload()
    check('pesan ditampilkan sebagai teks, bukan HTML', page.locator('.msg b').count() == 0 and page.locator('.msg img').count() == 0)
    # grup
    page.goto(S + '/chat')
    page.locator('details.chat-new').nth(1).locator('summary').click()
    page.fill('form[action="/chat/group"] [name=name]', 'Tim Pelayanan')
    page.locator('form[action="/chat/group"] label.choice:has-text("Dewi Operator") input').check()
    page.click('form[action="/chat/group"] button')
    grp_url = page.url
    check('grup dibuat dengan anggota', 'Grup "Tim Pelayanan" dibuat' in page.content() and '2 anggota' in page.content())
    page.fill('#chat-form textarea', 'Info untuk tim pelayanan.')
    page.press('#chat-form textarea', 'Enter')
    page.wait_for_selector('.msg.me:has-text("Info untuk tim")', timeout=5000)
    op.goto(grp_url)
    check('operator bisa membuka grup', 'Info untuk tim' in op.content())
    op.once('dialog', lambda d: d.accept())
    op.click('form[action$="/leave"] button')
    check('operator keluar dari grup', 'keluar dari grup' in op.content())
    r = op.goto(grp_url)
    check('bukan anggota tidak bisa membuka grup (404)', r.status == 404)
    r = op.request.get(grp_url + '/poll?after=0')
    check('bukan anggota tidak bisa mengambil pesan grup (404)', r.status == 404)
    try:
        with urllib.request.urlopen(P + '/chat', timeout=3) as rr: pub_status = rr.status
    except urllib.error.HTTPError as e: pub_status = e.code
    check('chat tidak tersedia di port publik', pub_status == 404)
    page.goto(S + '/audit')
    check('pembuatan grup & keluar grup tercatat di log', 'chat.group.create' in page.content() and 'chat.group.leave' in page.content())
    shot(page, '23-chat')

    print('\n[14d] Form dengan persetujuan, delegasi, laporan & grafik')
    import datetime
    def add_user(name, username, pw, role):
        page.goto(S + '/users')
        page.fill('form[action="/users"] [name=name]', name)
        page.fill('form[action="/users"] [name=username]', username)
        page.fill('form[action="/users"] [name=password]', pw)
        page.select_option('form[action="/users"] [name=role]', role)
        page.click('form[action="/users"] button')
    def login_as(username, pw):
        pg = browser.new_context(viewport={'width': 1280, 'height': 860}).new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto(S + '/login')
        pg.fill('[name=username]', username); pg.fill('[name=password]', pw); pg.click('button[type=submit]')
        return pg
    def cookie_of(pg):
        return {c['name']: c['value'] for c in pg.context.cookies()}['sipa_s']
    add_user('Budi Kepala', 'budi', 'budi1234', 'viewer')
    add_user('Rina Sekretaris', 'rina', 'rina1234', 'operator')
    page.goto(S + '/forms/new?template=suratkeluar')
    page.wait_for_selector('#builder .fcard')
    page.fill('#title', 'Surat Tugas')
    page.fill('#number_code', 'ST')
    check('daftar penyetuju tersembunyi saat "Langsung tercatat"', page.locator('.approval-only').is_hidden())
    page.check('[name=approval][value="1"]')
    check('daftar penyetuju muncul saat "Butuh persetujuan"', page.locator('.approval-only').is_visible())
    page.click('button:has-text("Simpan form")')
    check('wajib pilih penyetuju', 'Pilih minimal satu penyetuju' in page.content())
    page.check('[name=approval][value="1"]')
    page.check('.approval-only label:has-text("Budi Kepala") input')
    shot(page, '26-form-persetujuan')
    page.click('button:has-text("Simpan form")')
    st_id = re.search(r'/forms/(\d+)', page.url).group(1)
    check('form tampil "Perlu persetujuan" + nama penyetuju', 'Perlu persetujuan' in page.content() and 'Budi Kepala' in page.content())

    def input_st(pg, perihal):
        pg.goto(S + f'/forms/{st_id}/input')
        pg.fill('[name=a_f1]', '2026-12-18'); pg.fill('[name=a_f2]', 'Kecamatan'); pg.fill('[name=a_f3]', perihal)
        pg.click('button:has-text("ajukan persetujuan")')
        return re.search(r'/records/(\d+)', pg.url).group(1)
    op.goto(S + f'/forms/{st_id}/input')
    check('halaman input memberi tahu butuh persetujuan', 'Nomor resmi diberikan setelah disetujui' in op.content())
    r1 = input_st(op, 'Tugas pertama')
    check('data diajukan, status Menunggu persetujuan, belum bernomor',
          'diajukan untuk persetujuan' in op.content() and 'Menunggu persetujuan' in op.content() and '/ST/' not in op.content())
    check('operator bukan penyetuju: tidak ada tombol Setujui', op.locator('button:has-text("Setujui")').count() == 0)
    st, loc = post(f'/records/{r1}/approve', {}, cookie=cookie_of(op))
    op.goto(S + f'/records/{r1}')
    check('operator ditolak saat memaksa menyetujui lewat POST', 'Menunggu persetujuan' in op.content() and '/ST/' not in op.content())
    st, loc = post('/persetujuan/delegasi', {'to_user': '1', 'start_date': '2026-01-01', 'end_date': '2099-01-01'}, cookie=cookie_of(op))
    op.goto(S + '/persetujuan')
    check('bukan penyetuju tidak bisa membuat delegasi', st == 303 and 'Belum ada delegasi' in op.content() and 'Buat delegasi' not in op.content())

    budi = login_as('budi', 'budi1234')
    check('menu Persetujuan untuk penyetuju dengan badge 1', budi.locator('.side a[href="/persetujuan"] .count').inner_text().strip() == '1')
    budi.goto(S + '/persetujuan')
    check('daftar menunggu keputusan berisi pengajuan', 'Surat Tugas' in budi.content())
    shot(budi, '24-persetujuan')
    budi.goto(S + f'/records/{r1}')
    shot(budi, '27-detail-menunggu')
    budi.fill('form[action$="/approve"] [name=note]', 'Silakan berangkat')
    budi.click('button:has-text("Setujui")')
    m = re.search(r'Nomor resmi: ([^<]+)', budi.content())
    check('penyetuju menyetujui -> nomor resmi keluar', bool(m) and m.group(1).startswith('001/ST/'), m.group(1) if m else '')
    check('detail mencatat siapa yang menyetujui', 'Disetujui' in budi.content() and 'Budi Kepala' in budi.content() and 'Silakan berangkat' in budi.content())

    # delegasi Budi -> Rina
    end = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()
    budi.goto(S + '/persetujuan')
    budi.select_option('[name=to_user]', label='Rina Sekretaris')
    budi.fill('[name=end_date]', end)
    budi.fill('[name=note]', 'Cuti')
    budi.click('button:has-text("Simpan delegasi")')
    check('delegasi tersimpan & berlaku', 'Delegasi disimpan' in budi.content() and 'Berlaku' in budi.content())
    rina = login_as('rina', 'rina1234')
    rina.goto(S + '/persetujuan')
    check('penerima delegasi melihat pemberitahuan mewakili', 'Anda sedang mewakili' in rina.content() and 'Budi Kepala' in rina.content())
    r2 = input_st(op, 'Tugas kedua')
    rina.goto(S + f'/records/{r2}')
    check('kotak keputusan menandai "mewakili"', 'mewakili Budi Kepala' in rina.content())
    rina.click('button:has-text("Setujui")')
    check('penerima delegasi menyetujui -> 002', 'Nomor resmi: 002/ST/' in rina.content())
    check('tercatat "a.n." penyetuju asli', 'a.n. Budi Kepala' in rina.content())
    r3 = input_st(op, 'Tugas ketiga')
    rina.goto(S + f'/records/{r3}')
    rina.fill('form[action$="/approval-reject"] [name=reason]', 'Anggaran belum ada')
    rina.once('dialog', lambda d: d.accept())
    rina.click('form[action$="/approval-reject"] button')
    rina.goto(S + f'/records/{r3}')
    check('penerima delegasi menolak, alasan tersimpan', 'Ditolak' in rina.content() and 'Anggaran belum ada' in rina.content())
    # cabut delegasi
    budi.goto(S + '/persetujuan')
    budi.once('dialog', lambda d: d.accept())
    budi.click('form[action$="/cabut"] button')
    check('delegasi dicabut', 'Delegasi dicabut' in budi.content() and 'Dicabut' in budi.content())
    r4 = input_st(op, 'Tugas keempat')
    rina.goto(S + f'/records/{r4}')
    check('setelah dicabut, penerima tidak bisa menyetujui lagi', rina.locator('button:has-text("Setujui")').count() == 0)

    # laporan per form + grafik
    page.goto(S + f'/forms/{st_id}/laporan')
    c = page.content()
    check('laporan: grafik tren (SVG) tampil', page.locator('svg.chart').count() == 1)
    check('laporan: angka status (2 tercatat, 1 ditolak, 1 menunggu)',
          page.locator('.kpis .stat:has-text("Tercatat") b').inner_text() == '2'
          and page.locator('.kpis .stat:has-text("Ditolak") b').inner_text() == '1'
          and page.locator('.kpis .stat:has-text("Dalam proses") b').inner_text() == '1')
    check('laporan: per penyetuju termasuk "a.n."', 'Per penyetuju' in c and 'a.n. Budi Kepala' in c)
    page.hover('svg.chart .col >> nth=-1')
    check('tooltip grafik muncul saat diarahkan', page.locator('.tip').is_visible() and 'data' in page.locator('.tip').inner_text())
    shot(page, '25-laporan')
    page.click('a.pill:has-text("7 hari")')
    check('pilihan periode 7 hari', 'Periode: <b>7 hari</b>' in page.content())
    req = urllib.request.Request(S + f'/forms/{st_id}/laporan/export?p=30', headers={'Cookie': f'sipa_s={cookie_of(page)}'})
    with urllib.request.urlopen(req) as rr: zx = zipfile.ZipFile(io.BytesIO(rr.read()))
    wb = zx.read('xl/workbook.xml').decode()
    check('export laporan: sheet Ringkasan, Per penyetuju', 'Ringkasan' in wb and 'Per penyetuju' in wb)
    page.goto(S + '/audit')
    c = page.content()
    check('log: persetujuan & delegasi tercatat', all(a in c for a in ['record.approve', 'record.approval_reject', 'delegation.create', 'delegation.revoke']))
    page.goto(S + '/')
    check('beranda: grafik 30 hari & per form', page.locator('svg.chart').count() == 1 and 'Per form' in page.content())
    shot(page, '10-beranda')

    print('\n[14e] Add-on Penawaran: format surat, isian, tabel harga, tanda tangan bertingkat')
    import datetime as _dt
    _d = _dt.date.today()
    _rom = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][_d.month - 1]
    page.goto(S + '/')
    check('menu Penawaran tampil (add-on edisi open aktif)', page.locator('nav.side a[href="/penawaran"]').count() == 1)
    page.goto(S + '/penawaran')
    check('belum ada format -> petunjuk langkah', 'Belum ada format surat penawaran' in page.content())
    def add_signer(name, title, level, label):
        page.goto(S + '/penawaran/ttd')
        page.fill('#s_name', name); page.fill('#s_title', title); page.fill('#s_level', str(level)); page.fill('#s_label', label)
        page.click('form[action="/penawaran/ttd"] button[type=submit]')
    add_signer('Andi Staf', 'Staf Penjualan', 1, 'Hormat kami,')
    add_signer('Sari Manajer', 'Manajer Pemasaran', 2, 'Mengetahui,')
    add_signer('Dedi Direktur', 'Direktur Utama', 3, 'Menyetujui,')
    check('penanda tangan ditambahkan', 'Penanda tangan ditambahkan' in page.content() and page.locator('form.signer-row').count() == 3)
    rows = page.locator('.sigprev-wrap .sigprev')
    check('contoh posisi 3 orang: kiri atas Sari, kanan atas Andi, tengah bawah Dedi',
          rows.count() == 2 and rows.nth(0).locator('.sigbox').nth(0).inner_text().startswith('Sari')
          and rows.nth(0).locator('.sigbox').nth(1).inner_text().startswith('Andi')
          and 'mid' in rows.nth(1).get_attribute('class') and rows.nth(1).inner_text().startswith('Dedi'))
    shot(page, '28-penawaran-ttd')

    page.goto(S + '/penawaran/format/baru')
    check('format baru berisi contoh isi & isian bawaan', '{{tabel_item}}' in page.input_value('#body') and page.locator('#qf_rows tr').count() == 5)
    page.fill('#name', 'Penawaran Harga Barang')
    page.fill('#number_code', 'PNW')
    check('kop teks tersembunyi saat "Kop kantor"', page.locator('.kop-teks').is_hidden())
    page.check('[name=kop_mode][value="teks"]')
    check('kop teks muncul saat dipilih', page.locator('.kop-teks').is_visible())
    page.fill('#kop_text', 'PT CONTOH JAYA\nJl. Merdeka No. 1, Bandung')
    page.click('[data-add-row="qf_rows"]')
    page.locator('#qf_rows tr').last.locator('[name=f_label]').fill('Kontak klien')
    page.locator('#qf_rows tr').last.locator('[name=f_key]').fill('kontak')
    page.fill('#closing', page.input_value('#closing') + '\nKontak: {{kontak}} · {{catatan_khusus}}')
    page.fill('#footer', 'Rekening: BCA 123-456 a.n. PT Contoh Jaya')
    page.check('[name=signers] >> nth=2')
    shot(page, '29-penawaran-format')
    page.click('button:has-text("Simpan format")')
    check('format disimpan', 'Format disimpan' in page.content(), page.url)
    tpl_id = re.search(r'/penawaran/format/(\d+)', page.url).group(1)
    check('{{kode}} yang belum didefinisikan ditambah otomatis', page.locator('#qf_rows [name=f_key][value="catatan_khusus"]').count() == 1)
    page.goto(S + f'/penawaran/format/{tpl_id}/contoh')
    c = page.content()
    check('contoh cetak: kop teks, CONTOH, baris contoh', 'PT CONTOH JAYA' in c and 'CONTOH' in c and 'Contoh barang A' in c and f'001/PNW/{_rom}/{_d.year}' in c)

    rn = login_as('rina', 'rina1234')
    rn.goto(S + '/penawaran/baru')
    check('satu format aktif -> langsung ke formulir', f'/penawaran/baru/{tpl_id}' in rn.url)
    check('ttd bawaan format tercentang', rn.locator('[data-sg]:checked').count() == 3)
    check('pratinjau posisi ttd di formulir', rn.locator('#sg_preview .sigprev').count() == 2)
    rn.click('button:has-text("Terbitkan penawaran")')
    check('isian wajib ditahan di browser', f'/penawaran/baru/{tpl_id}' in rn.url and rn.locator('h1:has-text("Buat penawaran")').count() == 1)
    st, loc = post(f'/penawaran/baru/{tpl_id}', {'letter_date': _d.isoformat(), 'v_kota': 'Bandung'}, cookie=cookie_of(rn))
    check('server menolak isian wajib kosong (tidak terbit)', st == 200 and not loc)
    rn.fill('#v_kota', 'Bandung'); rn.fill('#v_perihal', 'Laptop Kantor'); rn.fill('#v_nama_klien', 'Dinas Kominfo')
    rn.fill('#v_alamat_klien', 'Jl. Asia Afrika 10\nBandung'); rn.fill('#v_kontak', 'Bu Wati 0812')
    items = rn.locator('#qi_rows tr')
    items.nth(0).locator('[name=it_desc]').fill('Laptop 14 inci'); items.nth(0).locator('[name=it_qty]').fill('3')
    items.nth(0).locator('[name=it_unit]').fill('unit'); items.nth(0).locator('[name=it_price]').fill('9000000')
    items.nth(1).locator('[name=it_desc]').fill('Instalasi'); items.nth(1).locator('[name=it_qty]').fill('1')
    items.nth(1).locator('[name=it_price]').fill('500000')
    check('total dihitung langsung (PPN 11%)', rn.inner_text('#qi_total') == 'Rp 30.525.000', rn.inner_text('#qi_total'))
    shot(rn, '30-penawaran-buat')
    rn.click('button:has-text("Terbitkan penawaran")')
    num1 = f'001/PNW/{_rom}/{_d.year}'
    check('penawaran terbit dengan nomor', f'nomor {num1}' in rn.content(), rn.url)
    q1 = re.search(r'/penawaran/(\d+)', rn.url).group(1)
    check('detail: total & terbilang', 'Rp 30.525.000' in rn.content() and 'tiga puluh juta lima ratus dua puluh lima ribu rupiah' in rn.content())
    rn.goto(S + f'/penawaran/{q1}/cetak')
    c = rn.content()
    check('cetak: isian diganti, kop, catatan kaki', 'Dinas Kominfo' in c and 'Laptop Kantor' in c and 'PT CONTOH JAYA' in c and 'Rekening: BCA' in c and '{{' not in c)
    check('cetak: tabel harga & subtotal/pajak', rn.locator('table.items tbody tr').count() == 2 and 'Rp 27.500.000' in c and 'Rp 3.025.000' in c)
    sr = rn.locator('.sigrow')
    check('cetak ttd 3 orang: kanan atas level 1, kiri atas level 2, tengah bawah level 3',
          sr.count() == 2 and 'Sari Manajer' in sr.nth(0).locator('.sig').nth(0).inner_text()
          and 'Andi Staf' in sr.nth(0).locator('.sig').nth(1).inner_text()
          and 'mid' in sr.nth(1).get_attribute('class') and 'Dedi Direktur' in sr.nth(1).inner_text())
    shot(rn, '31-penawaran-cetak')

    # 4 penanda tangan + level diatur per surat
    add_signer('Rudi Keuangan', 'Kepala Keuangan', 1, 'Diperiksa,')
    rn.goto(S + f'/penawaran/{q1}/ubah')
    rn.check('#sg_table tr:has-text("Rudi Keuangan") [data-sg]')
    rn.fill('#sg_table tr:has-text("Andi Staf") [data-sg-level]', '9')
    rn.click('button:has-text("Simpan perubahan")')
    check('perubahan disimpan, nomor tetap', 'Nomor tidak berubah' in rn.content() and num1 in rn.content())
    rn.goto(S + f'/penawaran/{q1}/cetak')
    sr = rn.locator('.sigrow')
    def who(i, j): return sr.nth(i).locator('.sig').nth(j).inner_text()
    check('cetak ttd 4 orang: kanan, kiri, kanan bawah, kiri bawah (urut level)',
          sr.count() == 2 and 'Rudi' in who(0, 1) and 'Sari' in who(0, 0) and 'Dedi' in who(1, 1) and 'Andi' in who(1, 0))

    rn.goto(S + '/penawaran/baru/' + tpl_id + '?dari=' + q1)
    check('duplikat: isian terbawa', rn.input_value('#v_nama_klien') == 'Dinas Kominfo')
    rn.fill('#v_nama_klien', 'RSUD Kota')
    rn.click('button:has-text("Terbitkan penawaran")')
    check('nomor kedua berurutan', f'002/PNW/{_rom}/{_d.year}' in rn.content())
    q2 = re.search(r'/penawaran/(\d+)', rn.url).group(1)
    rn.once('dialog', lambda d: d.accept())
    rn.fill('[name=reason]', 'Klien membatalkan')
    rn.click('button:has-text("Batalkan")')
    check('penawaran dibatalkan, nomor tetap terpakai', 'Penawaran dibatalkan' in rn.content() and 'Klien membatalkan' in rn.content())
    rn.goto(S + f'/penawaran/{q2}/cetak')
    check('cetak penawaran batal bertanda DIBATALKAN', rn.locator('.void').count() == 1)
    rn.goto(S + '/penawaran?q=Kominfo')
    check('cari penawaran', rn.locator('tbody tr').count() == 1 and num1 in rn.content())
    r = rn.goto(S + '/penawaran/format')
    check('operator tidak bisa membuka format surat (403)', r.status == 403)

    bd = login_as('budi', 'budi1234')
    bd.goto(S + '/penawaran')
    check('viewer bisa melihat daftar tanpa tombol buat', num1 in bd.content() and 'Buat penawaran' not in bd.content())
    st, loc = post(f'/penawaran/baru/{tpl_id}', {'letter_date': _d.isoformat(), 'v_kota': 'X', 'v_perihal': 'X', 'v_nama_klien': 'X'}, cookie=cookie_of(bd))
    check('viewer tidak bisa menerbitkan lewat POST (403)', st == 403)
    bd.close(); rn.close()

    page.goto(S + '/audit')
    c = page.content()
    check('log: format, ttd, terbit, ubah, batal tercatat', all(a in c for a in ['quote.template.create', 'quote.signer.create', 'quote.create', 'quote.edit', 'quote.void']))
    page.goto(S + '/settings')
    check('kartu Add-on di Pengaturan', 'Add-on' in page.content() and 'Edisi Open' in page.content())
    page.click('form[action="/settings/addon/penawaran"] button')
    check('add-on dimatikan: menu hilang', 'dimatikan' in page.content() and page.locator('nav.side a[href="/penawaran"]').count() == 0)
    try:
        with urllib.request.urlopen(urllib.request.Request(S + '/penawaran', headers={'Cookie': f'sipa_s={cookie_of(page)}'}), timeout=3) as rr: off_status = rr.status
    except urllib.error.HTTPError as e: off_status = e.code
    check('add-on mati: halaman Penawaran 404', off_status == 404)
    page.goto(S + '/settings')
    page.click('form[action="/settings/addon/penawaran"] button')
    page.goto(S + f'/penawaran/{q1}')
    check('add-on dinyalakan lagi: data tetap ada', num1 in page.content())
    try:
        with urllib.request.urlopen(P + '/penawaran', timeout=3) as rr: pub_status = rr.status
    except urllib.error.HTTPError as e: pub_status = e.code
    check('penawaran tidak tersedia di port publik', pub_status == 404)

    print('\n[14f] Menu akun (keluar dengan konfirmasi) & pilihan tampilan')
    page.goto(S + '/')
    check('tombol Keluar tidak lagi langsung di bar atas', page.locator('.top form[action="/logout"] button:visible').count() == 0)
    page.click('.usermenu summary')
    check('menu akun terbuka: akun saya, tampilan, keluar', page.locator('.um-pop').is_visible() and page.locator('.um-pop a[href="/account"]').count() == 1)
    page.keyboard.press('Escape')
    check('Escape menutup menu akun', page.locator('.um-pop').is_hidden())
    page.click('.usermenu summary')
    page.click('.um-pop button:has-text("Keluar")')
    check('Keluar meminta konfirmasi (dialog)', page.locator('#logout-dlg').is_visible() and 'Keluar dari SIPA?' in page.locator('#logout-dlg').inner_text())
    shot(page, '32-konfirmasi-keluar', full=False)
    page.click('#logout-dlg button:has-text("Batal")')
    check('Batal: dialog tertutup, tetap masuk', page.locator('#logout-dlg').is_hidden() and '/login' not in page.url)
    page.goto(S + '/')
    check('masih masuk setelah Batal', page.locator('.usermenu').count() == 1)
    rn = login_as('rina', 'rina1234')
    rn.click('.usermenu summary'); rn.click('.um-pop button:has-text("Keluar")'); rn.click('#logout-dlg button:has-text("Ya, keluar")')
    check('Ya, keluar: kembali ke halaman masuk', rn.url.endswith('/login'))
    rn.close()

    page.goto(S + '/settings#tampilan')
    check('pemilih tampilan kantor: 5 pilihan', page.locator('form[action="/settings/theme"] [data-theme-opt]').count() == 5)
    for th in ['gelap', 'kaca', 'neon', 'bento']:
        page.goto(S + '/settings#tampilan')
        page.click(f'form[action="/settings/theme"] label:has(input[value="{th}"])')
        page.wait_for_load_state()
        page.goto(S + '/')
        check(f'tampilan kantor "{th}" diterapkan', f'theme-{th}' in (page.locator('body').get_attribute('class') or ''))
        shot(page, f'33-tema-{th}', full=False)
    page.goto(S + '/settings#tampilan')
    page.click('form[action="/settings/theme"] label:has(input[value="neon"])')
    page.wait_for_load_state()
    lg = browser.new_context().new_page()
    lg.goto(S + '/login')
    check('halaman masuk ikut tampilan kantor', 'theme-neon' in (lg.locator('body').get_attribute('class') or ''))
    lg.goto(P + '/')
    check('formulir publik (HP) ikut tampilan kantor', 'theme-neon' in (lg.locator('body').get_attribute('class') or ''))
    lg.context.close()
    rn = login_as('rina', 'rina1234')
    rn.goto(S + '/account#tampilan')
    check('akun: ada opsi "Ikuti kantor" + 5 tampilan', rn.locator('form[action="/account/theme"] [data-theme-opt]').count() == 6)
    rn.click('form[action="/account/theme"] label:has(input[value="kaca"])')
    rn.wait_for_load_state()
    check('pilihan akun "kaca" berlaku untuk akun itu', 'theme-kaca' in (rn.locator('body').get_attribute('class') or ''))
    shot(rn, '34-tema-kaca-akun', full=False)
    page.goto(S + '/')
    check('akun lain tetap tampilan kantor', 'theme-neon' in (page.locator('body').get_attribute('class') or ''))
    rn.goto(S + '/account#tampilan')
    rn.click('form[action="/account/theme"] label:has(input[value=""])')
    rn.wait_for_load_state()
    check('"Ikuti kantor" kembali ke tampilan kantor', 'theme-neon' in (rn.locator('body').get_attribute('class') or ''))
    st, loc = post('/settings/theme', {'theme': 'xx'}, cookie=cookie_of(page))
    page.goto(S + '/')
    check('nilai tampilan tak dikenal ditolak', 'theme-neon' in (page.locator('body').get_attribute('class') or ''))
    st, loc = post('/settings/theme', {'theme': 'gelap'}, cookie=cookie_of(rn))
    check('operator tidak bisa mengubah tampilan kantor (403)', st == 403)
    rn.goto(S + '/forms')
    check('menu samping punya keterangan (title) untuk mode ikon', rn.locator('nav.side a[title]').count() >= 5)
    rn.close()
    page.goto(S + '/audit')
    check('log: tampilan kantor & akun tercatat', 'settings.theme' in page.content() and 'user.theme' in page.content())
    page.goto(S + '/settings#tampilan')
    page.click('form[action="/settings/theme"] label:has(input[value="standar"])')
    page.wait_for_load_state()
    page.goto(S + '/')
    check('kembali ke tampilan standar', 'theme-' not in (page.locator('body').get_attribute('class') or ''))

    print('\n[14c] Update aplikasi (rilis tiruan): manual & otomatis')
    import hashlib, http.server
    UPORT = int(os.environ.get('SIPA_UPDATE_PORT', '3109'))
    fake_exe = b'MZ' + os.urandom(300000)
    rel = {'tag': 'v0.1.5', 'digest': hashlib.sha256(fake_exe).hexdigest()}
    class Rel(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            if self.path == '/latest':
                body = json.dumps({'tag_name': rel['tag'], 'name': 'SIPA ' + rel['tag'], 'body': 'Catatan rilis:\n- fitur uji',
                    'published_at': '2026-12-16T09:00:00Z', 'html_url': f'http://127.0.0.1:{UPORT}/rel',
                    'assets': [{'name': 'SIPA.exe', 'size': len(fake_exe), 'digest': 'sha256:' + rel['digest'],
                                'browser_download_url': f'http://127.0.0.1:{UPORT}/SIPA.exe'}]}).encode()
                ctype = 'application/json'
            elif self.path == '/SIPA.exe':
                body, ctype = fake_exe, 'application/octet-stream'
            else:
                self.send_response(404); self.end_headers(); return
            self.send_response(200); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body))); self.end_headers()
            self.wfile.write(body)
    def update_until(cond, tries=60):
        for _ in range(tries):
            page.goto(S + '/update')
            if cond(page.content()): return True
            time.sleep(0.25)
        return False
    page.goto(S + '/update')
    check('update otomatis aktif secara bawaan', 'Aktif</span>' in page.content())
    page.click('form[action="/update/auto"] button')
    check('update otomatis bisa dimatikan', 'Update otomatis dimatikan' in page.content() and 'Nonaktif</span>' in page.content())
    page.goto(S + '/settings')
    check('kartu "Update aplikasi" di Pengaturan', 'Update aplikasi' in page.content() and 'href="/update"' in page.content())
    page.goto(S + '/update')
    page.click('form[action="/update/check"] button')
    check('tanpa internet: pesan jelas, SIPA tetap jalan', 'Tidak bisa terhubung ke server update' in page.content())
    relsrv = http.server.ThreadingHTTPServer(('127.0.0.1', UPORT), Rel)
    threading.Thread(target=relsrv.serve_forever, daemon=True).start()
    page.click('form[action="/update/check"] button')
    check('rilis lebih lama/sama -> "sudah versi terbaru"', 'SIPA sudah versi terbaru' in page.content())
    rel['tag'] = 'v9.9.9'; rel['digest'] = '0' * 64
    page.click('form[action="/update/check"] button')
    check('versi baru terdeteksi + catatan rilis', 'Tersedia versi 9.9.9' in page.content() and 'fitur uji' in page.content())
    page.click('form[action="/update/download"] button')
    check('SHA-256 beda -> update dibatalkan', update_until(lambda h: 'tidak cocok' in h))
    rel['digest'] = hashlib.sha256(fake_exe).hexdigest()
    page.click('form[action="/update/check"] button')
    page.click('form[action="/update/download"] button')
    check('unduhan diperiksa & siap dipasang', update_until(lambda h: 'Pasang update 9.9.9' in h))
    time.sleep(6)
    page.goto(S + '/update')
    check('update otomatis nonaktif -> tidak dipasang sendiri', 'Pasang update 9.9.9' in page.content() and 'Mode uji' not in page.content())
    page.once('dialog', lambda d: d.accept())
    page.click('form[action="/update/install"] button')
    check('pasang update (mode uji, installer tidak dijalankan)', 'Update sedang dipasang' in page.content() and 'Mode uji' in page.content())
    # Update otomatis: cek sendiri -> unduh sendiri -> pasang sendiri saat petugas tidak aktif (uji: 4 detik)
    rel['tag'] = 'v9.9.10'
    page.goto(S + '/update')
    page.click('form[action="/update/auto"] button')
    check('update otomatis dinyalakan lagi', 'Update otomatis dinyalakan' in page.content())
    check('otomatis: cek, unduh, lalu pasang saat senggang', update_until(lambda h: 'update 9.9.10 &quot;dipasang&quot; (otomatis)' in h or 'update 9.9.10 "dipasang" (otomatis)' in h, tries=120),
          re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', page.content()))[-400:])
    relsrv.shutdown()
    page.goto(S + '/backup')
    check('backup otomatis sebelum update', 'sebelum-update' in page.content())
    page.goto(S + '/audit')
    check('cek/unduh/pasang update tercatat di log', all(a in page.content() for a in ('update.check', 'update.download', 'update.install', 'update.auto.off', 'update.auto.on')))
    check('pemasangan otomatis tercatat di log', 'otomatis' in page.content())
    r = op.goto(S + '/update')
    check('operator tidak bisa membuka Update (403)', r.status == 403)

    print('\n[15] Error JS di browser')
    errors = [e for e in errors if '401' not in e]
    check('tidak ada error JavaScript', not errors, str(errors[:3]))

    print('\n[16] Matikan server dari Pengaturan (hanya admin di komputer server)')
    page.goto(S + '/settings')
    check('kartu "Server SIPA" tampil untuk admin di komputer server', 'Matikan server' in page.content())
    page.once('dialog', lambda d: d.accept())
    page.click('button:has-text("Matikan server")')
    check('halaman "Server SIPA dimatikan"', 'Server SIPA dimatikan' in page.content())
    import time; time.sleep(1.5)
    check('server benar-benar berhenti', not ping_on('127.0.0.1'))
    browser.close()

print(f'\nHasil: {ok} lulus, {bad} gagal')
sys.exit(1 if bad else 0)
