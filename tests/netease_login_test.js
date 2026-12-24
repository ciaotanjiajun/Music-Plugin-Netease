// 网易云插件新版登录协议离线回归测试：扫码 type=1 + chainId、短信发送、EAPI 登录、请求环境与错误映射。
// 运行：node tests/netease_login_test.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const EAPI_KEY = Buffer.from('e82ckenh8dichen8');
const WEAPI_IV = Buffer.from('0102030405060708');

function md5hex(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex');
}

function makePlugin(handler, initialState) {
  const logs = [];
  const requests = [];
  let saved = JSON.parse(JSON.stringify(initialState || {}));
  global.musicHost = {
    state: JSON.parse(JSON.stringify(initialState || {})),
    platform: 'windows',
    appVersion: '2026.12.24',
    async request(opts) {
      requests.push(opts);
      const resp = await handler(opts, requests.length - 1);
      if (!resp) throw new Error('unexpected request: ' + opts.url);
      return {
        status: resp.status === undefined ? 200 : resp.status,
        headers: resp.headers || {},
        body: typeof resp.body === 'string' ? resp.body : JSON.stringify(resp.body || {}),
      };
    },
    saveState(s) {
      saved = JSON.parse(JSON.stringify(s));
      global.musicHost.state = JSON.parse(JSON.stringify(s));
    },
    log(m) { logs.push(String(m)); },
  };
  delete require.cache[require.resolve(pluginPath)];
  const plugin = require(pluginPath);
  return { plugin, logs, requests, get saved() { return saved; } };
}

const json = (body, headers) => ({ status: 200, headers: headers || {}, body });

function parseForm(body) {
  return new URLSearchParams(String(body || ''));
}

// 固定 Math.random 为 0 时，weapi 随机密钥为 16 个 a，便于离线解密断言请求参数。
async function withFixedRandom(fn) {
  const original = Math.random;
  Math.random = () => 0;
  try {
    return await fn();
  } finally {
    Math.random = original;
  }
}

function decryptWeapiBody(body) {
  const form = parseForm(body);
  const params = form.get('params');
  assert.ok(params, 'weapi request should contain params');
  assert.ok(form.get('encSecKey'), 'weapi request should contain encSecKey');

  const outer = crypto.createDecipheriv(
    'aes-128-cbc',
    Buffer.from('a'.repeat(16), 'utf8'),
    WEAPI_IV,
  );
  outer.setAutoPadding(true);
  const innerBase64 = Buffer.concat([
    outer.update(Buffer.from(params, 'base64')),
    outer.final(),
  ]).toString('utf8');

  const inner = crypto.createDecipheriv(
    'aes-128-cbc',
    Buffer.from('0CoJUm6Qyw8W8jud', 'utf8'),
    WEAPI_IV,
  );
  inner.setAutoPadding(true);
  const plain = Buffer.concat([
    inner.update(Buffer.from(innerBase64, 'base64')),
    inner.final(),
  ]).toString('utf8');
  return JSON.parse(plain);
}

function decryptEapiBody(body) {
  const form = parseForm(body);
  const params = form.get('params');
  assert.ok(params, 'eapi request should contain params');
  assert.strictEqual(form.get('encSecKey'), null, 'eapi request must not contain encSecKey');
  assert.ok(/^[0-9A-F]+$/.test(params), 'eapi params should be uppercase hexadecimal');

  const decipher = crypto.createDecipheriv('aes-128-ecb', EAPI_KEY, null);
  decipher.setAutoPadding(true);
  const plain = Buffer.concat([
    decipher.update(Buffer.from(params, 'hex')),
    decipher.final(),
  ]).toString('utf8');
  const parts = plain.split('-36cd479b6b5-');
  assert.strictEqual(parts.length, 3, 'eapi plaintext should be url-data-digest');
  const [requestPath, data, digest] = parts;
  const payload = JSON.parse(data);
  assert.strictEqual(
    digest,
    md5hex('nobody' + requestPath + 'use' + data + 'md5forencrypt'),
    'eapi digest should match request path and JSON body',
  );
  return { params, requestPath, data, digest, payload };
}

function expectedEapiHex(requestPath, data) {
  const digest = md5hex('nobody' + requestPath + 'use' + data + 'md5forencrypt');
  const plain = requestPath + '-36cd479b6b5-' + data + '-36cd479b6b5-' + digest;
  const cipher = crypto.createCipheriv('aes-128-ecb', EAPI_KEY, null);
  cipher.setAutoPadding(true);
  return Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]).toString('hex').toUpperCase();
}

function assertLoginHeaders(opts, expectedDeviceId) {
  const headers = opts.headers || {};
  assert.strictEqual(opts.method, 'POST');
  assert.ok(
    String(headers['User-Agent'] || '').includes('NeteaseMusicDesktop/2.3.17.1034'),
    'login request should use PC desktop User-Agent',
  );
  assert.strictEqual(headers['Accept-Language'], 'zh-CN,zh-Hans;q=0.9');
  assert.strictEqual(headers['Referer'], 'https://music.163.com');
  assert.ok(String(headers['Cookie'] || '').includes('__remember_me=true'), 'cookie header should include __remember_me=true');
  assert.ok(String(headers['Cookie'] || '').includes('deviceId='), 'cookie header should include deviceId');
  if (expectedDeviceId) {
    assert.ok(
      String(headers['Cookie'] || '').includes('deviceId=' + expectedDeviceId),
      'cookie header should reuse the same deviceId',
    );
  }
  assert.strictEqual(headers['Content-Type'], 'application/x-www-form-urlencoded');
}

(async () => {
  let passed = 0;
  const ok = (name) => { passed++; console.log('PASS', name); };

  // 1. 版本号与 handshake 一致
  {
    const h = makePlugin(async () => { throw new Error('no network expected'); });
    const hs = await h.plugin.dispatch('handshake', {});
    assert.strictEqual(headerVersion, '2026.12.24.10', 'unexpected header version: ' + headerVersion);
    assert.strictEqual(hs.plugin.version, '2026.12.24.10');
    ok('handshake version is 2026.12.24.10');
  }

  // 2. 扫码创建/轮询使用 type=1，二维码 URL 含 chainId，deviceId 持久化并跨实例复用
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/login/qrcode/unikey')) return json({ code: 200, unikey: 'qr-key-1' });
      if (opts.url.includes('/weapi/login/qrcode/client/login')) return json({ code: 801, message: '等待扫码' });
      throw new Error('unexpected request: ' + opts.url);
    });

    const created = await withFixedRandom(() => h.plugin.dispatch('auth.qr.create', {}));
    const req1 = h.requests[0];
    assert.strictEqual(req1.url, 'https://music.163.com/weapi/login/qrcode/unikey');
    assertLoginHeaders(req1);
    const p1 = decryptWeapiBody(req1.body);
    assert.deepStrictEqual(p1, { type: 1 }, 'qr create must send type=1 only');

    const urlMatch = /^https:\/\/music\.163\.com\/login\?codekey=qr-key-1&chainId=v1_([0-9A-F]{52})_web_login_(\d+)$/.exec(created.url);
    assert.ok(urlMatch, 'unexpected qr url: ' + created.url);
    const deviceId = urlMatch[1];
    assert.ok(Number(urlMatch[2]) > 0, 'chainId should include millisecond timestamp');
    assert.ok(String(req1.headers.Cookie).includes('deviceId=' + deviceId));
    assert.strictEqual(h.saved.ncm_device_id, deviceId);
    assert.strictEqual(JSON.parse(h.saved.ncm_cookies).deviceId, deviceId);

    const polled = await withFixedRandom(() => h.plugin.dispatch('auth.qr.poll', { key: 'qr-key-1' }));
    assert.strictEqual(polled.status, 'waiting');
    const req2 = h.requests[1];
    assert.strictEqual(req2.url, 'https://music.163.com/weapi/login/qrcode/client/login');
    assertLoginHeaders(req2, deviceId);
    assert.deepStrictEqual(decryptWeapiBody(req2.body), { key: 'qr-key-1', type: 1 });

    // 模拟重启插件实例：沿用已保存状态，deviceId 不应重新生成。
    const h2 = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/login/qrcode/unikey')) return json({ code: 200, unikey: 'qr-key-2' });
      throw new Error('unexpected request: ' + opts.url);
    }, h.saved);
    const created2 = await withFixedRandom(() => h2.plugin.dispatch('auth.qr.create', {}));
    const m2 = /chainId=v1_([0-9A-F]{52})_web_login_\d+/.exec(created2.url);
    assert.ok(m2);
    assert.strictEqual(m2[1], deviceId, 'deviceId should persist across plugin reloads');
    assert.strictEqual(h2.saved.ncm_device_id, deviceId);
    ok('qr create/poll use type=1, include chainId and reuse persisted deviceId');
  }

  // 3. 扫码已扫描/授权成功写入 MUSIC_U，后续账号请求复用同 Cookie 与 deviceId
  {
    let pollCount = 0;
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/login/qrcode/unikey')) return json({ code: 200, unikey: 'qr-key-3' });
      if (opts.url.includes('/weapi/login/qrcode/client/login')) {
        pollCount++;
        if (pollCount === 1) return json({ code: 802, message: '已扫描，等待确认' });
        return json({ code: 803, message: '授权成功' }, {
          'set-cookie': [
            'MUSIC_U=qr-music-u-value; Path=/; HttpOnly',
            '__csrf=qr-csrf-value; Path=/',
          ],
        });
      }
      if (opts.url.includes('/weapi/nuser/account/get')) {
        return json({ code: 200, profile: { userId: 7, nickname: '扫码用户', avatarUrl: 'https://example.invalid/u.jpg' } });
      }
      throw new Error('unexpected request: ' + opts.url);
    });

    const created = await withFixedRandom(() => h.plugin.dispatch('auth.qr.create', {}));
    const did = /chainId=v1_([0-9A-F]{52})_web_login_\d+/.exec(created.url)[1];

    const scanned = await withFixedRandom(() => h.plugin.dispatch('auth.qr.poll', { key: 'qr-key-3' }));
    assert.strictEqual(scanned.status, 'scanned');
    assert.strictEqual(scanned.message, '已扫描，等待确认');

    const authorized = await withFixedRandom(() => h.plugin.dispatch('auth.qr.poll', { key: 'qr-key-3' }));
    assert.strictEqual(authorized.status, 'authorized');
    assert.strictEqual(authorized.account.nickname, '扫码用户');

    const accountReq = h.requests[h.requests.length - 1];
    assert.ok(accountReq.url.includes('/weapi/nuser/account/get'));
    assert.ok(accountReq.url.includes('csrf_token=qr-csrf-value'));
    assertLoginHeaders(accountReq, did);
    assert.ok(String(accountReq.headers.Cookie).includes('MUSIC_U=qr-music-u-value'));

    const savedCookies = JSON.parse(h.saved.ncm_cookies);
    assert.strictEqual(savedCookies.MUSIC_U, 'qr-music-u-value');
    assert.strictEqual(savedCookies.__csrf, 'qr-csrf-value');
    const exported = await h.plugin.dispatch('auth.cookie.export', {});
    assert.ok(exported.cookie.includes('MUSIC_U=qr-music-u-value'));
    const logText = h.logs.join('\n');
    assert.ok(!logText.includes('qr-music-u-value'), 'logs must not leak MUSIC_U');
    assert.ok(!logText.includes('MUSIC_U='), 'logs must not print Cookie');
    ok('qr scanned/authorized captures MUSIC_U and account reuses Cookie and deviceId');
  }

  // 4. 短信验证码发送：interface 域名 + weapi + cellphone/ctcode/secrete + 请求环境
  {
    const h = makePlugin(async (opts) => {
      if (opts.url === 'https://interface.music.163.com/weapi/sms/captcha/sent') {
        return json({ code: 200, data: true });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const res = await withFixedRandom(() => h.plugin.dispatch('auth.sms.send', { phone: '13800000000' }));
    assert.deepStrictEqual(res, { ok: true });
    const req = h.requests[0];
    assert.strictEqual(req.url, 'https://interface.music.163.com/weapi/sms/captcha/sent');
    assert.strictEqual(new URL(req.url).hostname, 'interface.music.163.com');
    assertLoginHeaders(req, JSON.parse(h.saved.ncm_cookies).deviceId);
    assert.deepStrictEqual(decryptWeapiBody(req.body), {
      cellphone: '13800000000',
      ctcode: 86,
      secrete: 'music_middleuser_pclogin',
    });
    ok('sms captcha uses interface host, new params and login headers');
  }

  // 5. 手机号密码登录：EAPI 请求、参数、加密格式、Cookie 持久化
  {
    const h = makePlugin(async (opts) => {
      if (opts.url === 'https://interface.music.163.com/eapi/w/login/cellphone') {
        return json({ code: 200, message: '登录成功' }, {
          'set-cookie': 'MUSIC_U=pwd-music-u; Path=/; HttpOnly',
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });

    const res = await h.plugin.dispatch('auth.login.phone', { phone: '13800000000', password: 'secret-pass' });
    assert.deepStrictEqual(res, { ok: true });
    const req = h.requests[0];
    assert.strictEqual(req.url, 'https://interface.music.163.com/eapi/w/login/cellphone');
    const deviceId = JSON.parse(h.saved.ncm_cookies).deviceId;
    assertLoginHeaders(req, deviceId);
    const dec = decryptEapiBody(req.body);
    assert.strictEqual(dec.requestPath, '/api/w/login/cellphone');
    assert.deepStrictEqual(dec.payload, {
      phone: '13800000000',
      countrycode: 86,
      remember: 'true',
      type: '1',
      https: 'true',
      password: md5hex('secret-pass'),
    });
    assert.strictEqual(dec.params, expectedEapiHex('/api/w/login/cellphone', dec.data));
    assert.strictEqual(JSON.parse(h.saved.ncm_cookies).MUSIC_U, 'pwd-music-u');
    const exported = await h.plugin.dispatch('auth.cookie.export', {});
    assert.ok(exported.cookie.includes('MUSIC_U=pwd-music-u'));
    assert.ok(!h.logs.join('\n').includes('pwd-music-u'), 'logs must not leak login token');
    ok('phone password login uses EAPI AES-128-ECB params and persists MUSIC_U');
  }

  // 6. 短信验证码登录：EAPI captcha 参数，成功后写入 MUSIC_U 并复用同一 deviceId
  {
    const h = makePlugin(async (opts) => {
      if (opts.url === 'https://interface.music.163.com/weapi/sms/captcha/sent') {
        return json({ code: 200, data: true });
      }
      if (opts.url === 'https://interface.music.163.com/eapi/w/login/cellphone') {
        return json({ code: 200, token: 'sms-music-u' });
      }
      throw new Error('unexpected request: ' + opts.url);
    });

    await withFixedRandom(() => h.plugin.dispatch('auth.sms.send', { phone: '13800000000' }));
    const smsDevice = JSON.parse(h.saved.ncm_cookies).deviceId;
    const res = await h.plugin.dispatch('auth.login.sms', { phone: '13800000000', captcha: '2468' });
    assert.deepStrictEqual(res, { ok: true });
    const req = h.requests[1];
    assert.strictEqual(req.url, 'https://interface.music.163.com/eapi/w/login/cellphone');
    assertLoginHeaders(req, smsDevice);
    const dec = decryptEapiBody(req.body);
    assert.strictEqual(dec.requestPath, '/api/w/login/cellphone');
    assert.deepStrictEqual(dec.payload, {
      phone: '13800000000',
      countrycode: 86,
      remember: 'true',
      type: '1',
      https: 'true',
      captcha: '2468',
    });
    assert.strictEqual(JSON.parse(h.saved.ncm_cookies).MUSIC_U, 'sms-music-u');
    const state = await h.plugin.dispatch('auth.state', {});
    assert.strictEqual(state.loggedIn, true);
    ok('sms captcha login uses EAPI, captures token and reuses sms deviceId');
  }

  // 7. 风控码与风控文案统一映射，日志保留请求路径、原始 code 和 msg，版本提示不混入风控提示
  {
    const RISK_MESSAGE = '网易云风控拦截，请暂停尝试并稍后再试，或改用扫码 / Cookie 登录';
    const secretCookie = 'super-secret-music-u';
    let eapiMode = '8821';
    const h = makePlugin(async (opts) => {
      if (opts.url === 'https://interface.music.163.com/eapi/w/login/cellphone') {
        if (eapiMode === '8821') return json({ code: 8821, msg: '需要行为验证码验证' });
        return json({ code: 8822, msg: '当前登录存在安全风险，请稍后再试' });
      }
      if (opts.url === 'https://interface.music.163.com/weapi/sms/captcha/sent') {
        return json({ code: 503, msg: '本次操作已拦截，请稍后再试' });
      }
      if (opts.url.includes('/weapi/login/qrcode/unikey')) {
        return json({ code: 500, msg: '当前版本过低，请更新版本后重试' });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: JSON.stringify({ MUSIC_U: secretCookie }) });

    let err1;
    try {
      await h.plugin.dispatch('auth.login.sms', { phone: '13800000000', captcha: '0000' });
    } catch (e) { err1 = e; }
    assert.ok(err1, '8821 should reject');
    assert.strictEqual(err1.code, 8821);
    assert.strictEqual(err1.message, RISK_MESSAGE, '8821 should map to risk-control prompt');
    assert.ok(!err1.message.includes('更新版本'));
    assert.strictEqual(err1.payload.msg, '需要行为验证码验证');

    eapiMode = '8822';
    let err2;
    try {
      await h.plugin.dispatch('auth.login.phone', { phone: '13800000000', password: 'secret' });
    } catch (e) { err2 = e; }
    assert.ok(err2, '8822 should reject');
    assert.strictEqual(err2.code, 8822);
    assert.strictEqual(err2.message, RISK_MESSAGE, '8822 should map to risk-control prompt');
    assert.strictEqual(err2.payload.msg, '当前登录存在安全风险，请稍后再试');

    let err3;
    try {
      await withFixedRandom(() => h.plugin.dispatch('auth.sms.send', { phone: '13800000000' }));
    } catch (e) { err3 = e; }
    assert.ok(err3, 'security risk message should reject');
    assert.strictEqual(err3.code, 503);
    assert.strictEqual(err3.message, RISK_MESSAGE, 'message-only risk wording should map to risk-control prompt');
    assert.ok(!err3.message.includes('本次操作已拦截'));
    assert.ok(!err3.message.includes('更新版本'));

    let err4;
    try {
      await withFixedRandom(() => h.plugin.dispatch('auth.qr.create', {}));
    } catch (e) { err4 = e; }
    assert.ok(err4, 'version message should reject');
    assert.strictEqual(err4.code, 500);
    assert.ok(err4.message.includes('登录校验'));
    assert.ok(!err4.message.includes('更新版本'));
    assert.ok(!err4.message.includes('版本过低'));

    const logText = h.logs.join('\n');
    assert.ok(logText.includes('/eapi/w/login/cellphone code=8821'), 'log should include path and 8821 code');
    assert.ok(logText.includes('需要行为验证码验证'), 'log should preserve raw 8821 message');
    assert.ok(logText.includes('/eapi/w/login/cellphone code=8822'), 'log should include path and 8822 code');
    assert.ok(logText.includes('当前登录存在安全风险，请稍后再试'), 'log should preserve raw risk message');
    assert.ok(logText.includes('/weapi/sms/captcha/sent code=503'), 'log should include path and risk code');
    assert.ok(logText.includes('本次操作已拦截，请稍后再试'), 'log should preserve blocked operation message');
    assert.ok(logText.includes('/weapi/login/qrcode/unikey code=500'), 'log should include path and version code');
    assert.ok(logText.includes('当前版本过低，请更新版本后重试'), 'log should preserve raw version message');
    assert.ok(!logText.includes(secretCookie), 'log must not leak Cookie value');
    assert.ok(!logText.includes('MUSIC_U='), 'log must not print Cookie');
    ok('8821/8822 and risk wording map to risk prompt; version errors and logs stay intact');
  }

  // 8. 登录风控失败不自动重试、不重置 deviceId、不清空或覆盖已有 Cookie
  {
    const fixedDeviceId = '111122223333444455556666777788889999AAAABBBBCCCCDDDDEEEEFFFF0000';
    const initialCookies = {
      MUSIC_U: 'existing-music-u',
      __csrf: 'existing-csrf',
      deviceId: fixedDeviceId,
    };
    let attempts = 0;
    let loginAttempts = 0;
    const h = makePlugin(async (opts) => {
      attempts++;
      if (opts.url.includes('/weapi/nuser/account/get')) {
        return json({ code: 200, profile: { userId: 7, nickname: '已有登录用户' } });
      }
      if (opts.url === 'https://interface.music.163.com/eapi/w/login/cellphone') {
        loginAttempts++;
        return json({
          code: 8822,
          msg: '当前登录存在安全风险，请稍后再试',
          cookie: 'MUSIC_U=should-not-replace; __csrf=should-not-replace',
        }, {
          'set-cookie': [
            'MUSIC_U=; Path=/; Max-Age=0',
            '__csrf=deleted; Path=/',
          ],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, {
      ncm_cookies: JSON.stringify(initialCookies),
      ncm_device_id: fixedDeviceId,
    });

    let err;
    try {
      await h.plugin.dispatch('auth.login.sms', { phone: '13800000000', captcha: '1234' });
    } catch (e) { err = e; }
    assert.ok(err, 'risk failure should reject');
    assert.strictEqual(err.code, 8822);
    assert.strictEqual(err.message, '网易云风控拦截，请暂停尝试并稍后再试，或改用扫码 / Cookie 登录');
    assert.strictEqual(loginAttempts, 1, 'login failure must not auto retry');
    assert.deepStrictEqual(JSON.parse(h.saved.ncm_cookies), initialCookies, 'login failure must preserve existing cookies');
    assert.strictEqual(h.saved.ncm_device_id, fixedDeviceId, 'login failure must not regenerate deviceId');
    assert.strictEqual((await h.plugin.dispatch('auth.state', {})).loggedIn, true);
    const exported = await h.plugin.dispatch('auth.cookie.export', {});
    assert.ok(exported.cookie.includes('MUSIC_U=existing-music-u'));
    assert.ok(!exported.cookie.includes('should-not-replace'));
    assert.strictEqual(loginAttempts, 1, 'checking auth state/export must not retry login');
    ok('login failure keeps cookies/deviceId, does not retry or capture error cookies');
  }

  // 9. 退出登录清空 Cookie，但 deviceId 继续复用
  {
    const initial = {
      ncm_cookies: JSON.stringify({ MUSIC_U: 'logout-music-u', __csrf: 'logout-csrf', deviceId: 'ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCD' }),
      ncm_device_id: 'ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCD',
    };
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/logout')) return json({ code: 200 });
      if (opts.url.includes('/weapi/login/qrcode/unikey')) return json({ code: 200, unikey: 'qr-key-4' });
      throw new Error('unexpected request: ' + opts.url);
    }, initial);
    await withFixedRandom(() => h.plugin.dispatch('auth.logout', {}));
    assert.strictEqual((await h.plugin.dispatch('auth.state', {})).loggedIn, false);
    assert.ok(!JSON.stringify(h.saved).includes('logout-music-u'), 'logout should clear login cookie');
    const created = await withFixedRandom(() => h.plugin.dispatch('auth.qr.create', {}));
    assert.ok(created.url.includes('chainId=v1_ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCD_web_login_'));
    const qrReq = h.requests[h.requests.length - 1];
    assert.ok(String(qrReq.headers.Cookie).includes('deviceId=ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCD'));
    assert.ok(!String(qrReq.headers.Cookie).includes('MUSIC_U='));
    ok('logout clears login cookies while keeping deviceId stable');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});