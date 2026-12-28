import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkMacValue } from '../src/ecpay.js';

// 綠界官方測試向量（來源：github.com/ECPay/ECPay-API-Skill test-vectors/checkmacvalue.json）
const { vectors } = JSON.parse(fs.readFileSync(new URL('./ecpay-vectors.json', import.meta.url)));
for (const v of vectors.filter((x) => x.method === 'SHA256' && !/E-Ticket/i.test(x.name))) {
  test(`CheckMacValue：${v.name}`, () => {
    assert.equal(checkMacValue(v.params, v.hashKey, v.hashIV), v.expected);
  });
}
