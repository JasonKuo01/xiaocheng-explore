// 本機啟動：npm start
import { app, init, BASE, ADMIN_PATH, paymentLabel } from './app.js';

const PORT = Number(process.env.PORT) || 3000;
await init();
app.listen(PORT, () => {
  console.log(`小城探索 已啟動：${BASE}`);
  console.log(`管理後台：${BASE}${ADMIN_PATH}`);
  console.log(`金流：${paymentLabel()}`);
});
