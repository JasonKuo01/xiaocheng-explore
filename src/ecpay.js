// 綠界科技 ECPay 全方位金流（AIO）串接
// 文件：https://developers.ecpay.com.tw/?p=2509
import crypto from 'node:crypto';

export function config() {
  const env = process.env.ECPAY_ENV === 'production' ? 'production' : 'stage';
  return {
    env,
    merchantId: process.env.ECPAY_MERCHANT_ID || '',
    hashKey: process.env.ECPAY_HASH_KEY || '',
    hashIV: process.env.ECPAY_HASH_IV || '',
    choosePayment: process.env.ECPAY_CHOOSE_PAYMENT || 'Credit',
    action: env === 'production'
      ? 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5'
      : 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5',
  };
}

/** 綠界的 URL encode：等同 .NET HttpUtility.UrlEncode 後轉小寫 */
function ecpayEncode(s) {
  return encodeURIComponent(s)
    .replace(/%20/g, '+')
    .replace(/~/g, '%7e')
    .replace(/'/g, '%27')
    .toLowerCase();
}

/** CheckMacValue（EncryptType=1，SHA256） */
export function checkMacValue(params, hashKey, hashIV) {
  const keys = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue')
    .sort((a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
  const raw = `HashKey=${hashKey}&${keys.map((k) => `${k}=${params[k]}`).join('&')}&HashIV=${hashIV}`;
  return crypto.createHash('sha256').update(ecpayEncode(raw)).digest('hex').toUpperCase();
}

export function verify(params) {
  const c = config();
  if (!params || typeof params.CheckMacValue !== 'string') return false;
  const expect = Buffer.from(checkMacValue(params, c.hashKey, c.hashIV));
  const got = Buffer.from(params.CheckMacValue.toUpperCase());
  return expect.length === got.length && crypto.timingSafeEqual(expect, got);
}

/** 台北時間 yyyy/MM/dd HH:mm:ss */
function tradeDate(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}/${p.month}/${p.day} ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
}

// 綠界的品名以 # 分隔多項商品，其他符號也可能被拒
const clean = (s, n) => String(s).replace(/[#&<>"'\\|]/g, ' ').slice(0, n);

/**
 * 產生要送往綠界付款頁的表單欄位。瀏覽器拿到後以 POST 自動送出。
 * @returns {{action:string, fields:Record<string,string>}}
 */
export function buildCheckout({ tradeNo, total, itemName, tradeDesc, baseUrl }) {
  const c = config();
  if (!c.merchantId || !c.hashKey || !c.hashIV) throw new Error('ECPay 尚未設定：請在 .env 填入 ECPAY_MERCHANT_ID / ECPAY_HASH_KEY / ECPAY_HASH_IV');
  const fields = {
    MerchantID: c.merchantId,
    MerchantTradeNo: tradeNo,
    MerchantTradeDate: tradeDate(),
    PaymentType: 'aio',
    TotalAmount: String(total),
    TradeDesc: clean(tradeDesc, 200),
    ItemName: clean(itemName, 400),
    ReturnURL: `${baseUrl}/ecpay/return`,          // 綠界伺服器背景通知（必須是對外可連的網址）
    OrderResultURL: `${baseUrl}/ecpay/result`,     // 付款完成後把使用者導回
    ClientBackURL: `${baseUrl}/#tickets`,
    ChoosePayment: c.choosePayment,
    EncryptType: '1',
    NeedExtraPaidInfo: 'N',
  };
  fields.CheckMacValue = checkMacValue(fields, c.hashKey, c.hashIV);
  return { action: c.action, fields };
}
