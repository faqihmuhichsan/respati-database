// Buat kunci VAPID untuk web push. Jalankan sekali, lalu simpan hasilnya
// sebagai secret Fly.io (VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY).
//   node scripts/buat-vapid.js
const webpush = require('web-push');

const keys = webpush.generateVAPIDKeys();
console.log('Salin dua baris kunci ini ke Fly.io secrets.');
console.log('  VAPID_PUBLIC_KEY=' + keys.publicKey);
console.log('  VAPID_PRIVATE_KEY=' + keys.privateKey);
