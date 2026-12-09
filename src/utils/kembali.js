/**
 * URL tujuan setelah simpan/batal. Hanya alamat di dalam aplikasi yang diterima.
 */
function tujuanAman(value, fallback = '/') {
  const s = String(value || '').trim();
  return s.startsWith('/') && !s.startsWith('//') ? s : fallback;
}

module.exports = { tujuanAman };
