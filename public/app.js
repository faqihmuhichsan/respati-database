/* Interaksi kecil: tombol mata pada password dan kursor dengan jejak. */
(function () {
  'use strict';

  // ---------- Toast sukses dengan animasi ----------
  var jamToast = null;
  function toastSukses(teks) {
    var kotak = document.getElementById('toast-sukses');
    if (!kotak) return;
    var baris = kotak.querySelector('.toast-teks');
    if (baris) baris.textContent = teks || 'Data tersimpan.';
    kotak.classList.remove('tampil');
    // Paksa animasi mulai lagi bila toast tampil dua kali berturut-turut.
    void kotak.offsetWidth;
    kotak.classList.add('tampil');
    clearTimeout(jamToast);
    jamToast = setTimeout(function () { kotak.classList.remove('tampil'); }, 5200);
  }
  window.toastSukses = toastSukses;
  // Toast muncul saat halaman selesai dimuat dan flash sukses ada.
  var pesanFlash = document.querySelector('[data-flash-sukses]');
  if (pesanFlash && pesanFlash.getAttribute('data-flash-sukses')) {
    setTimeout(function () { toastSukses(pesanFlash.getAttribute('data-flash-sukses')); }, 80);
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

  var loncengWrap = document.getElementById('panel-notifikasi');
  if (!loncengWrap) return;

  var tombol = loncengWrap.querySelector('[data-panel-notifikasi]');
  var menu = loncengWrap.querySelector('[data-panel-notifikasi-menu]');
  var list = loncengWrap.querySelector('#lonceng-list');
  var badge = loncengWrap.querySelector('#lonceng-titik');
  var formTandaiSemua = loncengWrap.querySelector('[data-panel-notifikasi-tandai-semua]');

  function lewatiScript(n) {
    var el = list.querySelector('.lonceng-item[data-notif-id="' + n + '"]');
    if (!el) return false;
    if (el.dataset.notifBaca === '1') return true;
    el.dataset.notifBaca = '1';
    var tanda = el.querySelector('.lonceng-tanda');
    if (tanda) tanda.remove();
    return false;
  }

  function hitungTidakBaca(baris) {
    var jumlah = 0;
    baris.forEach(function (el) {
      if (el.dataset.notifBaca !== '1') jumlah += 1;
    });
    return jumlah;
  }

  function ubahBadge(jumlah) {
    if (!badge) return;
    if (jumlah <= 0) { badge.remove(); return; }
    badge.textContent = jumlah > 9 ? '9+' : String(jumlah);
  }

  function renderBaris(notifikasi) {
    if (!list) return;
    var html = '';
    notifikasi.forEach(function (n) {
      var jenisIcon = 'bi-';
      if (n.jenis === 'pengingat') jenisIcon += 'calendar-event';
      else if (n.jenis === 'hadir') jenisIcon += 'check-lg';
      else jenisIcon += 'bell';
      var tanda = !n.dibaca ? '<span class="lonceng-tanda"><i class="bi bi-circle-fill"></i></span>' : '';
      html += '<div class="lonceng-item" data-notif-id="' + n.id + '" data-notif-baca="' + (n.dibaca ? '1' : '0') + '" data-notif-judul="' + (n.judul || '') + '">'
        + '<span class="lonceng-ikon"><i class="' + jenisIcon + '"></i></span>'
        + '<span class="min-w-0"><span class="d-block fw-semibold text-truncate">' + (n.judul || '') + '</span><span class="d-block small text-secondary">' + (n.waktu || '') + '</span></span>'
        + tanda
        + '</div>';
    });
    if (!html) html = '<div class="lonceng-kosong">Belum ada notifikasi.</div>';
    list.innerHTML = html;
  }

  function muatNotifikasi() {
    if (!menu) return;
    fetch('/api/notifikasi', { credentials: 'same-origin', headers: { 'accept': 'application/json' } })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.notifikasi) return;
        renderBaris(d.notifikasi);
        var jumlah = d.notifikasi.filter(function (n) { return !n.dibaca; }).length;
        ubahBadge(jumlah);
      })
      .catch(function () {});
  }

  function tandaiSemuaDibaca() {
    if (!formTandaiSemua) return;
    fetch('/api/notifikasi/semua-baca', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'accept': 'application/json' },
      body: JSON.stringify({}),
    })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.ok) return;
        if (list) list.querySelectorAll('.lonceng-item').forEach(function (el) { lewatiScript(el.dataset.notifId); });
        var baris = list ? Array.prototype.slice.call(list.children) : [];
        var jumlah = hitungTidakBaca(baris);
        ubahBadge(jumlah);
        if (jumlah === 0 && formTandaiSemua) formTandaiSemua.style.display = 'none';
      })
      .catch(function () {});
  }

  if (tombol) {
    tombol.addEventListener('click', function () {
      if (menu && !menu.classList.contains('show')) {
        muatNotifikasi();
      }
    });
  }

  if (formTandaiSemua) {
    formTandaiSemua.addEventListener('click', function () {
      tandaiSemuaDibaca();
    });
  }

})();


// ---------- Alert modal: sukses, gagal, peringatan, konfirmasi ----------
(function () {
  'use strict';
  var pakaiAnimasi = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    if (toastEl.classList) {
      var daftar = Array.prototype.slice.call(toastEl.classList);
      daftar.forEach(function (c) { if (c.indexOf('toast-') === 0) toastEl.classList.remove(c); });
      if (kelas) toastEl.classList.add(kelas);
    }
    if (pakaiAnimasi) {
      void toastEl.offsetWidth;
      toastEl.classList.add('tampil');
    } else {
      toastEl.classList.add('tampil');
    }
    clearTimeout(jamToast);
    jamToast = setTimeout(sembunyi, 4000);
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
    var bentuk = bahaya ? 'btn-danger' : 'btn-teal';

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
})();
