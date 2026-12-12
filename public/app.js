/* Interaksi kecil: tombol mata pada password dan kursor dengan jejak. */
(function () {
  'use strict';

  // Flash dari server tampil sebagai popup beranimasi: sukses, gagal, atau peringatan.
  var pesanFlash = document.querySelector('[data-flash-pesan]');
  if (pesanFlash && pesanFlash.getAttribute('data-flash-pesan')) {
    var jenisFlash = pesanFlash.getAttribute('data-flash-jenis');
    var tipeFlash = jenisFlash === 'danger' ? 'gagal' : jenisFlash === 'warning' ? 'peringatan' : 'sukses';
    setTimeout(function () {
      if (window.showAlert) window.showAlert(tipeFlash, pesanFlash.getAttribute('data-flash-pesan'));
    }, 80);
  }

  // ---------- Tombol mata pada setiap input password ----------
  document.querySelectorAll('input[type="password"]').forEach(function (input) {
    if (input.dataset.tanpaMata === '1') return;
    var bungkus = document.createElement('div');
    bungkus.className = 'password-field';
    input.parentNode.insertBefore(bungkus, input);
    bungkus.appendChild(input);

    var tombol = document.createElement('button');
    tombol.type = 'button';
    tombol.className = 'password-toggle';
    tombol.setAttribute('aria-label', 'Lihat password');
    tombol.title = 'Lihat password';
    tombol.innerHTML = '<i class="bi bi-eye"></i>';
    bungkus.appendChild(tombol);

    tombol.addEventListener('click', function () {
      var lihat = input.type === 'password';
      input.type = lihat ? 'text' : 'password';
      tombol.innerHTML = '<i class="bi bi-' + (lihat ? 'eye-slash' : 'eye') + '"></i>';
      var label = lihat ? 'Sembunyikan password' : 'Lihat password';
      tombol.setAttribute('aria-label', label);
      tombol.title = label;
      input.focus();
    });
  });

  // ---------- Kursor dengan cincin yang mengikuti gerak ----------
  var tenang = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pakaiMouse = window.matchMedia('(pointer: fine)').matches;
  if (!pakaiMouse) return;

  var titik = document.createElement('div');
  titik.className = 'kursor-titik';
  var cincin = document.createElement('div');
  cincin.className = 'kursor-cincin';
  document.body.appendChild(titik);
  document.body.appendChild(cincin);

  var x = window.innerWidth / 2;
  var y = window.innerHeight / 2;
  var rx = x;
  var ry = y;

  document.addEventListener('mousemove', function (e) {
    x = e.clientX;
    y = e.clientY;
    document.body.classList.add('kursor-aktif');
    titik.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    var sasaran = e.target.closest && e.target.closest('a, button, .btn, summary, .form-select, .form-check-input');
    cincin.classList.toggle('di-atas', Boolean(sasaran));
  });

  document.addEventListener('mousedown', function () {
    cincin.classList.add('klik');
  });
  document.addEventListener('mouseup', function () {
    cincin.classList.remove('klik');
  });
  document.documentElement.addEventListener('mouseleave', function () {
    document.body.classList.remove('kursor-aktif');
  });

  // Bila animasi dimatikan di sistem, cincin tetap ada tetapi tanpa jeda.
  if (tenang) {
    cincin.style.transition = 'none';
    document.addEventListener('mousemove', function (e) {
      cincin.style.transform = 'translate3d(' + e.clientX + 'px,' + e.clientY + 'px,0)';
    });
    return;
  }

  (function gerak() {
    rx += (x - rx) * 0.2;
    ry += (y - ry) * 0.2;
    cincin.style.transform = 'translate3d(' + rx + 'px,' + ry + 'px,0)';
    window.requestAnimationFrame(gerak);
  })();
})();

(function () {
  'use strict';

  function formatWaktu(iso) {
    if (!iso) return '';
    var d = new Date(String(iso).replace(' ', 'T'));
    if (isNaN(d.getTime())) return iso;
    var detik = Math.floor((Date.now() - d.getTime()) / 1000);
    if (detik < 60) return 'Baru saja';
    if (detik < 3600) return Math.floor(detik / 60) + ' menit lalu';
    if (detik < 86400) return Math.floor(detik / 3600) + ' jam lalu';
    if (detik < 604800) return Math.floor(detik / 86400) + ' hari lalu';
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function escapeHtml(teks) {
    return String(teks || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderList(list, notifikasi) {
    if (!list) return;
    if (!notifikasi || !notifikasi.length) {
      list.innerHTML = '<div class="lonceng-kosong">Belum ada notifikasi.</div>';
      return;
    }
    var html = '';
    notifikasi.slice(0, 10).forEach(function (n) {
      var icon = n.jenis === 'pengingat' ? 'calendar-event' : 'bell';
      var belum = !n.dibaca;
      html += '<div class="lonceng-item ' + (belum ? 'belum' : '') + '" data-notif-id="' + escapeHtml(n.id) + '">'
        + '<span class="lonceng-ikon"><i class="bi bi-' + icon + '"></i></span>'
        + '<span class="min-w-0 flex-grow-1">'
        + '<span class="d-block fw-semibold">' + escapeHtml(n.judul || '') + '</span>'
        + (n.isi ? '<span class="d-block small text-secondary">' + escapeHtml(n.isi) + '</span>' : '')
        + '<span class="d-block small text-secondary">' + escapeHtml(formatWaktu(n.waktu)) + '</span>'
        + '</span>'
        + (belum ? '<span class="lonceng-tanda"><i class="bi bi-circle-fill"></i></span>' : '')
        + '</div>';
    });
    list.innerHTML = html;
  }

  function setBadge(wrap, jumlah) {
    var btn = wrap.querySelector('[data-panel-notifikasi]');
    if (!btn) return;
    var badge = btn.querySelector('[data-lonceng-badge]');
    if (jumlah <= 0) {
      if (badge) badge.remove();
      return;
    }
    var teks = jumlah > 9 ? '9+' : String(jumlah);
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'lonceng-titik';
      badge.setAttribute('data-lonceng-badge', '');
      btn.appendChild(badge);
    }
    badge.textContent = teks;
  }

  function muat(wrap) {
    return fetch('/api/notifikasi', { credentials: 'same-origin', headers: { 'accept': 'application/json' } })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.ok) return;
        var list = wrap.querySelector('[data-lonceng-list]');
        renderList(list, d.notifikasi || []);
        var belum = (d.notifikasi || []).filter(function (n) { return !n.dibaca; }).length;
        setBadge(wrap, belum);
      })
      .catch(function () {});
  }

  function tandaiSemua(wrap) {
    return fetch('/api/notifikasi/semua-baca', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'accept': 'application/json' },
      body: JSON.stringify({})
    })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.ok) return;
        muat(wrap);
        // perbarui panel lain juga
        document.querySelectorAll('.lonceng-wrap').forEach(function (w) {
          if (w !== wrap) muat(w);
        });
      })
      .catch(function () {});
  }

  document.querySelectorAll('.lonceng-wrap').forEach(function (wrap) {
    var btn = wrap.querySelector('[data-panel-notifikasi]');
    var btnTandai = wrap.querySelector('[data-tandai-semua]');
    if (btn) {
      btn.addEventListener('click', function () { muat(wrap); });
      // Kunci scroll halaman saat panel notifikasi terbuka (khususnya HP), supaya panel tidak ikut lari.
      btn.addEventListener('shown.bs.dropdown', function () { document.body.classList.add('notif-terbuka'); });
      btn.addEventListener('hidden.bs.dropdown', function () { document.body.classList.remove('notif-terbuka'); });
    }
    if (btnTandai) {
      btnTandai.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        tandaiSemua(wrap);
      });
    }
    // Klik satu pesan: langsung ditandai sudah dibaca.
    var list = wrap.querySelector('[data-lonceng-list]');
    if (list) {
      list.addEventListener('click', function (e) {
        var item = e.target.closest ? e.target.closest('.lonceng-item') : null;
        if (!item || !item.classList.contains('belum')) return;
        var id = item.getAttribute('data-notif-id');
        if (!id) return;
        fetch('/api/notifikasi/baca', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', 'accept': 'application/json' },
          body: JSON.stringify({ id: id })
        })
          .then(function (r) { return r && r.ok ? r.json() : null; })
          .then(function (d) {
            if (!d || !d.ok) return;
            item.classList.remove('belum');
            var tanda = item.querySelector('.lonceng-tanda');
            if (tanda) tanda.remove();
            muat(wrap);
          })
          .catch(function () {});
      });
    }
  });
})();

// ---------- Alert modal: sukses, gagal, peringatan, konfirmasi ----------
(function () {
  'use strict';
  var toast = document.getElementById('toast-sukses');
  var jamToast = null;
  var jenisGambar = { sukses: 'check-circle-fill', gagal: 'x-circle-fill', peringatan: 'exclamation-triangle-fill', konfirmasi: 'question-circle-fill' };

  function sembunyi() {
    if (!toast) return;
    toast.classList.remove('tampil');
    clearTimeout(jamToast);
  }

  function tampil(toastEl, kelas, ikon, teks) {
    if (!toastEl) return;
    toastEl.classList.remove('tampil');
    var isi = toastEl.querySelector('.toast-teks');
    var ikonEl = toastEl.querySelector('.bi');
    if (teks != null && isi) isi.textContent = teks;
    if (ikon && ikonEl) ikonEl.className = 'bi bi-' + ikon;
    // Kelas dasar .toast-sukses tetap dipakai; hanya warna jenis pesan yang diganti.
    toastEl.classList.remove('toast-gagal', 'toast-peringatan');
    if (kelas && kelas !== 'toast-sukses') toastEl.classList.add(kelas);
    // Paksa animasi mulai lagi bila popup tampil dua kali berturut-turut.
    void toastEl.offsetWidth;
    toastEl.classList.add('tampil');
    clearTimeout(jamToast);
    // Pesan gagal dan peringatan tetap tampil sampai ditutup sendiri.
    if (kelas === 'toast-gagal' || kelas === 'toast-peringatan') return;
    jamToast = setTimeout(sembunyi, 2200);
  }

  function alertSukses(teks) {
    tampil(toast, 'toast-sukses', jenisGambar.sukses, teks);
  }
  function alertGagal(teks) {
    tampil(toast, 'toast-gagal', jenisGambar.gagal, teks);
  }
  function alertPeringatan(teks) {
    tampil(toast, 'toast-peringatan', jenisGambar.peringatan, teks);
  }

  window.showAlert = function (tipe, teks, opsi) {
    teks = teks || '';
    opsi = opsi || {};
    if (tipe === 'sukses') alertSukses(teks);
    else if (tipe === 'gagal') alertGagal(teks);
    else if (tipe === 'peringatan') alertPeringatan(teks);
    else if (tipe === 'konfirmasi') {
      var tombolForm = (opsi.form || false) && typeof opsi.form === 'string' ? document.querySelector(opsi.form) : (opsi.form || null);
      var tombolBtn = opsi.tombol && opsi.tombol.nodeType === 1 ? opsi.tombol : null;
      var sasaran = tombolForm || tombolBtn;
      if (!sasaran) {
        alertGagal('Aksi tidak dilanjutkan. Tombol tidak ditemukan.');
        return;
      }
      if (opsi.langsung) {
        sasaran.click();
        return;
      }
      showConfirm('konfirmasi', teks, sasaran, opsi.label, opsi.bahaya);
    }
  };

  window.showConfirm = function (tipe, teks, sasaran, label, bahaya) {
    var dialog = document.getElementById('dialog-hapus');
    if (!dialog) return;
    var judul = dialog.querySelector('#dialog-judul');
    var isi = dialog.querySelector('#dialog-teks');
    var lanjut = dialog.querySelector('[data-dialog-lanjut]');
    var batal = dialog.querySelector('[data-dialog-batal]');
    if (!judul || !isi || !lanjut || !batal) return;
    var judulTeks = tipe === 'konfirmasi' ? 'Konfirmasi' : (tipe === 'peringatan' ? 'Peringatan' : 'Info');
    var labelTeks = label || (tipe === 'peringatan' ? 'Tutup' : 'Lanjutkan');
    var bahaya = (bahaya === true);

    judul.textContent = judulTeks;
    isi.textContent = teks || '';
    lanjut.textContent = labelTeks;
    lanjut.className = 'btn btn-sm ' + (bahaya && tipe === 'konfirmasi' ? 'btn-danger' : 'btn-teal');
    dialog.hidden = false;
    document.body.classList.add('dialog-buka');
    function tutup() {
      dialog.hidden = true;
      document.body.classList.remove('dialog-buka');
    }
    lanjut.addEventListener('click', function () {
      tutup();
      sasaran.click();
    }, { once: true });
    batal.addEventListener('click', tutup, { once: true });
    setTimeout(function () { if (!dialog.hidden) batal.focus(); }, 0);
  };

  window.closeAlert = sembunyi;

  // Tombol silang pada pesan gagal dan peringatan.
  var tombolTutup = toast ? toast.querySelector('.toast-tutup') : null;
  if (tombolTutup) tombolTutup.addEventListener('click', sembunyi);

  // Saat panel lonceng terbuka, popup disembunyikan dulu supaya tidak bertumpuk.
  document.querySelectorAll('.lonceng').forEach(function (tombol) {
    tombol.addEventListener('shown.bs.dropdown', function () {
      if (toast) toast.classList.add('toast-paused');
    });
    tombol.addEventListener('hidden.bs.dropdown', function () {
      if (toast) toast.classList.remove('toast-paused');
    });
  });
})();
// Drawer sidebar generus (mobile/tablet)
(function(){
  var btn=document.getElementById('tombol-menu-generus');
  var drawer=document.getElementById('drawer-generus');
  var overlay=document.getElementById('drawer-overlay');
  if(!btn||!drawer||!overlay) return;
  function tutup(){drawer.classList.remove('terbuka');overlay.classList.remove('tampil');btn.setAttribute('aria-expanded','false');}
  function buka(){drawer.classList.add('terbuka');overlay.classList.add('tampil');btn.setAttribute('aria-expanded','true');}
  btn.addEventListener('click',function(){ if(drawer.classList.contains('terbuka')) tutup(); else buka(); });
  overlay.addEventListener('click',tutup);
  drawer.querySelectorAll('a').forEach(function(a){a.addEventListener('click',tutup);});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')tutup();});
})();

// Konfirmasi untuk form generus yang ditandai data-konfirmasi (tombol merah bila data-bahaya="1")
document.querySelectorAll('form[data-konfirmasi]').forEach(function(form){
  form.addEventListener('submit', function(e){
    e.preventDefault();
    if (window.showConfirm) window.showConfirm('konfirmasi', form.getAttribute('data-konfirmasi') || 'Yakin melanjutkan?', form, form.getAttribute('data-konfirmasi-label') || 'Ya, lanjutkan', form.getAttribute('data-bahaya') === '1');
  });
});
