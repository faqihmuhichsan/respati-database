/* Interaksi kecil: tombol mata pada password dan kursor dengan jejak. */
(function () {
  'use strict';

  // ---------- Tombol hapus dengan dialog kustom ----------
  function toastSukses(teks) {
    var kotak = document.getElementById('toast-sukses');
    if (!kotak) return;
    var baris = kotak.querySelector('.toast-teks');
    if (baris) baris.textContent = teks || 'Data tersimpan. الحمدلله جزاً الله خيرا.';
    kotak.classList.remove('d-none');
    clearTimeout(toast._jam);
    toast._jam = setTimeout(function () { kotak.classList.add('d-none'); }, 6000);
  }
  window.toastSukses = toastSukses;
  // Toast muncul hanya saat halaman selesai dimuat dan flash sukses ada.
  if (document.getElementById('toast-sukses')) {
    var pesanFlash = document.querySelector('[data-flash-sukses]');
    if (pesanFlash) toastSukses(pesanFlash.getAttribute('data-flash-sukses'));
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

  // ---------- Tombol hapus dengan dialog kustom ----------
  document.querySelectorAll('form[data-dialog-utama]').forEach(function (form) {
    var dialog = document.getElementById('dialog-hapus');
    if (!dialog) return;
    var judul = dialog.querySelector('#dialog-judul');
    var isi = dialog.querySelector('#dialog-teks');
    var lanjut = dialog.querySelector('[data-dialog-lanjut]');
    var batal = dialog.querySelector('[data-dialog-batal]');
    var yangDiform = null;

    function tutup() {
      dialog.hidden = true;
      yangDiform = null;
      document.body.classList.remove('dialog-buka');
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      judul.textContent = form.getAttribute('data-dialog-judul') || 'Konfirmasi';
      isi.textContent = form.getAttribute('data-dialog-teks') || '';
      yangDiform = form;
      dialog.hidden = false;
      document.body.classList.add('dialog-buka');
      batal.focus();
    });

    batal.addEventListener('click', tutup);
    dialog.addEventListener('click', function (e) { if (e.target === dialog) tutup(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') tutup(); });
    lanjut.addEventListener('click', function () {
      if (yangDiform) yangDiform.submit();
    });
  });
})();
