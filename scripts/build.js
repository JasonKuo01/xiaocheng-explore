// Vercel 建置：把瀏覽器需要的共用檔案複製到 public/，讓 CDN 直接提供
import fs from 'node:fs';

fs.mkdirSync('public/shared', { recursive: true });
fs.mkdirSync('public/vendor', { recursive: true });
fs.copyFileSync('src/shared/rules.js', 'public/shared/rules.js');
fs.copyFileSync('node_modules/qrcode-generator/qrcode.js', 'public/vendor/qrcode.js');
console.log('已複製 shared/rules.js 與 vendor/qrcode.js 到 public/');
