const fs = require('fs');
const p = 'views/generus/form.ejs';
let s = fs.readFileSync(p, 'utf8');
const lama = '      <div class="mt-4 d-flex gap-2">\n        <button class="btn btn-teal" type="submit">Simpan</button>';
if (!s.includes(lama)) throw new Error('tidak ditemukan');
const ganti = '      <div class="mt-4 d-flex flex-wrap gap-2 align-items-center">\n        <button class="btn btn-teal" type="submit">Simpan</button>\n        <span class="small text-secondary">Simpan data generus tambahan atau ubah data lama. <%= mode === \'ubah\' && data.id ? \'Data ' + data.id + ' akan tersimpan.\' : \'Data baru akan disimpan.\' %></span>';
s = s.replace(lama, ganti);
fs.writeFileSync(p, s);
console.log('label simpan ditambah');
