// 网易云插件取流与登录态校验离线回归测试。
// 运行：node tests/netease_stream_test.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const WEAPI_IV = Buffer.from('0102030405060708');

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
  const form = new URLSearchParams(String(body || ''));
  const params = form.get('params');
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

function assertContentHeaders(opts, expectedCookiePart) {
  const headers = opts.headers || {};
  assert.strictEqual(opts.method, 'POST');
  assert.ok(
    String(headers['User-Agent'] || '').includes('Mozilla/5.0')
      && String(headers['User-Agent'] || '').includes('Chrome/'),
    'content request should use web User-Agent',
  );
  assert.ok(
    !String(headers['User-Agent'] || '').includes('NeteaseMusicDesktop/'),
    'content request must not use desktop client UA',
  );
  assert.strictEqual(headers['Referer'], 'https://music.163.com/');
  assert.strictEqual(headers['Origin'], 'https://music.163.com');
  const cookie = String(headers['Cookie'] || '');
  assert.ok(!cookie.includes('__remember_me'), 'content Cookie must not include __remember_me');
  assert.ok(!cookie.includes('NeteaseMusicDesktop'));
  if (expectedCookiePart) {
    assert.ok(cookie.includes(expectedCookiePart), 'content Cookie should reuse login Cookie: ' + expectedCookiePart);
  }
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

  // 2. 免费歌曲可取流，请求使用网页 UA / Referer / Origin 与 apiCookieHeader
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({
          code: 200,
          data: [{
            id: 101,
            url: 'http://m10.music.126.net/free.mp3',
            code: 200,
            fee: 0,
            freeTrialInfo: null,
            level: 'standard',
            msg: 'ok',
          }],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: JSON.stringify({ MUSIC_U: 'free-music-u', deviceId: 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333444455556666777788889999' }) });

    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [101], br: 320000 }));
    assert.ok(res['101'], 'free song should resolve');
    assert.strictEqual(res['101'].url, 'https://m10.music.126.net/free.mp3');
    assert.ok(res['101'].headers['User-Agent'].includes('Mozilla/5.0'));
    assert.strictEqual(res['101'].headers['Referer'], 'https://music.163.com/');
    assert.ok(!res._errors, 'free song should not produce _errors');

    assert.strictEqual(h.requests.length, 1, 'free song should not call legacy fallback');
    const req = h.requests[0];
    assert.ok(req.url.includes('/weapi/song/enhance/player/url/v1'));
    assertContentHeaders(req, 'MUSIC_U=free-music-u');
    assert.ok(String(req.headers.Cookie).includes('os=pc'));
    assert.ok(String(req.headers.Cookie).includes('appver='));
    assert.deepStrictEqual(decryptWeapiBody(req.body), {
      ids: '[101]', level: 'exhigh', encodeType: 'mp3',
    });

    const logText = h.logs.join('\n');
    assert.ok(logText.includes('stream.resolve v1 id=101'));
    assert.ok(logText.includes('code=200'));
    assert.ok(logText.includes('fee=0'));
    assert.ok(logText.includes('freeTrialInfo=null'));
    assert.ok(logText.includes('level=standard'));
    assert.ok(logText.includes('msg=ok'));
    assert.ok(!logText.includes('free-music-u'), 'logs must not print Cookie');
    ok('free song resolves with web content headers and metadata logs');
  }

  // 3. VIP 匿名请求无 URL：不伪造地址，回退旧接口一次后仍返回真实原因
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({
          code: 200,
          data: [{
            id: 202,
            url: null,
            code: -110,
            fee: 1,
            freeTrialInfo: { start: 0, end: 30 },
            level: 'standard',
            msg: 'VIP 歌曲需要会员',
          }],
        });
      }
      if (opts.url.includes('/weapi/song/enhance/player/url')) {
        return json({
          code: 200,
          data: [{
            id: 202,
            url: null,
            code: -110,
            fee: 1,
            freeTrialInfo: { start: 0, end: 30 },
            level: 'standard',
            msg: 'VIP 歌曲需要会员',
          }],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });

    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [202], br: 128000 }));
    assert.strictEqual(res['202'], undefined, 'VIP anonymous request must not return a fake URL');
    assert.ok(res._errors && res._errors['202'], 'VIP anonymous request should report an error');
    const err = res._errors['202'];
    assert.strictEqual(err.code, -110);
    assert.strictEqual(err.fee, 1);
    assert.deepStrictEqual(err.freeTrialInfo, { start: 0, end: 30 });
    assert.strictEqual(err.level, 'standard');
    assert.strictEqual(err.msg, 'VIP 歌曲需要会员');
    assert.strictEqual(err.reason, 'vip_required');
    assert.ok(err.message.includes('会员') && err.message.includes('付费'));

    assert.strictEqual(h.requests.length, 2, 'v1 no URL should call legacy fallback once');
    assert.ok(h.requests[0].url.includes('/weapi/song/enhance/player/url/v1'));
    assert.ok(h.requests[1].url.includes('/weapi/song/enhance/player/url'));
    assertContentHeaders(h.requests[0]);
    assertContentHeaders(h.requests[1]);
    assert.deepStrictEqual(decryptWeapiBody(h.requests[0].body), {
      ids: '[202]', level: 'standard', encodeType: 'mp3',
    });
    assert.deepStrictEqual(decryptWeapiBody(h.requests[1].body), {
      ids: '[202]', br: 128000,
    });
    const logText = h.logs.join('\n');
    assert.ok(logText.includes('fallback song/enhance/player/url'));
    assert.ok(logText.includes('code=-110'));
    assert.ok(logText.includes('fee=1'));
    assert.ok(logText.includes('freeTrialInfo={"start":0,"end":30}'));
    assert.ok(logText.includes('msg=VIP 歌曲需要会员'));
    ok('VIP anonymous request has no URL, falls back once and reports real reason');
  }

  // 4. 内容接口隔离：登录 Cookie 可用，但不携带 __remember_me 与桌面 UA
  {
    const staleRememberCookie = JSON.stringify({
      MUSIC_U: 'content-music-u',
      __remember_me: 'true',
      deviceId: '111122223333444455556666777788889999AAAABBBBCCCCDDDDEEEEFFFF0000',
    });
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({ code: 200, data: [{ id: 303, url: 'https://cdn.example/303.mp3', code: 200, fee: 0 }] });
      }
      if (opts.url.includes('/weapi/song/detail')) {
        return json({ code: 200, songs: [{ id: 303, name: '内容接口测试' }] });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: staleRememberCookie });

    const streamRes = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [303] }));
    assert.ok(streamRes['303'] && streamRes['303'].url);
    assertContentHeaders(h.requests[0], 'MUSIC_U=content-music-u');

    await withFixedRandom(() => h.plugin.dispatch('track.detail', { ids: [303] }));
    assert.ok(h.requests[1].url.includes('/weapi/song/detail'));
    assertContentHeaders(h.requests[1], 'MUSIC_U=content-music-u');
    ok('content APIs and stream.resolve use web headers and strip __remember_me');
  }

  // 5. v1 无 URL 时回退旧接口能补到可播地址
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({ code: 200, data: [{ id: 404, url: null, code: 200, fee: 0, level: 'standard', msg: 'v1 empty' }] });
      }
      if (opts.url.includes('/weapi/song/enhance/player/url')) {
        return json({ code: 200, data: [{ id: 404, url: 'http://cdn.example/fallback.mp3', code: 200, fee: 0, level: 'standard', msg: 'ok' }] });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [404] }));
    assert.strictEqual(res['404'].url, 'https://cdn.example/fallback.mp3');
    assert.ok(!res._errors);
    assert.strictEqual(h.requests.length, 2);
    ok('v1 without URL falls back to legacy endpoint and returns playable URL');
  }

  // 6. 错误原因区分：301 / -110 / 404 / -200 / 风控码，元数据完整保留
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({
          code: 200,
          data: [
            { id: 301, url: null, code: 301, fee: 0, freeTrialInfo: null, level: 'standard', msg: '需要登录' },
            { id: 302, url: null, code: -110, fee: 1, freeTrialInfo: null, level: 'higher', msg: '会员专享' },
            { id: 303, url: null, code: 404, fee: 0, freeTrialInfo: null, level: 'standard', msg: '无版权' },
            { id: 304, url: null, code: -200, fee: 0, freeTrialInfo: null, level: 'standard', msg: '已下架' },
            { id: 305, url: null, code: 8822, fee: 0, freeTrialInfo: null, level: 'standard', msg: '当前登录存在安全风险' },
          ],
        });
      }
      if (opts.url.includes('/weapi/song/enhance/player/url')) {
        return json({ code: 200, data: [] });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: JSON.stringify({ MUSIC_U: 'matrix-music-u' }) });

    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [301, 302, 303, 304, 305] }));
    for (const id of ['301', '302', '303', '304', '305']) {
      assert.strictEqual(res[id], undefined, 'unplayable track must not return URL: ' + id);
      assert.ok(res._errors && res._errors[id], 'missing error for ' + id);
    }
    assert.strictEqual(res._errors['301'].reason, 'login_expired');
    assert.ok(res._errors['301'].message.includes('重新登录'));
    assert.strictEqual(res._errors['302'].reason, 'vip_required');
    assert.strictEqual(res._errors['302'].fee, 1);
    assert.strictEqual(res._errors['302'].level, 'higher');
    assert.strictEqual(res._errors['303'].reason, 'copyright_unavailable');
    assert.ok(res._errors['303'].message.includes('无版权'));
    assert.strictEqual(res._errors['304'].reason, 'copyright_unavailable');
    assert.ok(res._errors['304'].message.includes('下架'));
    assert.strictEqual(res._errors['305'].reason, 'risk_blocked');
    assert.ok(res._errors['305'].message.includes('风控'));
    assert.strictEqual(res._errors['305'].code, 8822);
    const logText = h.logs.join('\n');
    assert.ok(logText.includes('code=301'));
    assert.ok(logText.includes('code=-110'));
    assert.ok(logText.includes('code=404'));
    assert.ok(logText.includes('code=-200'));
    assert.ok(logText.includes('code=8822'));
    assert.ok(logText.includes('level=higher'));
    assert.ok(!logText.includes('matrix-music-u'), 'logs must not print Cookie');
    ok('stream errors distinguish login/VIP/copyright/risk with raw metadata');
  }

  // 7. 网络失败：v1 请求异常时返回 network_error 且不伪造地址
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        throw new Error('socket timeout');
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: JSON.stringify({ MUSIC_U: 'net-music-u' }) });
    const res = await h.plugin.dispatch('stream.resolve', { ids: [505] });
    assert.strictEqual(res['505'], undefined);
    assert.strictEqual(res._errors['505'].reason, 'network_error');
    assert.ok(res._errors['505'].message.includes('网络'));
    assert.strictEqual(h.requests.length, 1, 'network failure should not retry fallback');
    const logText = h.logs.join('\n');
    assert.ok(logText.includes('stream.resolve v1 failed'));
    assert.ok(logText.includes('socket timeout'));
    assert.ok(!logText.includes('net-music-u'));
    ok('network failure is classified without fake URL or Cookie leak');
  }

  // 8. auth.state 校验 Cookie 是否过期 / 账号是否失效
  {
    let mode = 'expired';
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/nuser/account/get')) {
        if (mode === 'expired') return json({ code: 301, msg: '需要登录' });
        if (mode === 'empty') return json({ code: 200, profile: null });
        if (mode === 'network') throw new Error('network down');
        return json({ code: 200, profile: { userId: 7, nickname: '有效用户' } });
      }
      throw new Error('unexpected request: ' + opts.url);
    }, { ncm_cookies: JSON.stringify({ MUSIC_U: 'stale-music-u' }) });

    const expired = await h.plugin.dispatch('auth.state', {});
    assert.strictEqual(expired.loggedIn, false);
    assert.strictEqual(expired.hasSession, false);
    assert.strictEqual(expired.expired, true);
    assert.ok(expired.message.includes('重新登录'));
    assert.ok(h.requests[0].url.includes('/weapi/nuser/account/get'));
    assert.ok(String(h.requests[0].headers['User-Agent']).includes('NeteaseMusicDesktop/2.3.17.1034'));
    assert.ok(String(h.requests[0].headers.Cookie).includes('__remember_me=true'));

    mode = 'empty';
    const empty = await h.plugin.dispatch('auth.state', {});
    assert.strictEqual(empty.loggedIn, false);
    assert.strictEqual(empty.expired, true);
    assert.ok(empty.message.includes('重新登录'));

    mode = 'valid';
    const valid = await h.plugin.dispatch('auth.state', {});
    assert.strictEqual(valid.loggedIn, true);
    assert.strictEqual(valid.hasSession, true);

    mode = 'network';
    const uncertain = await h.plugin.dispatch('auth.state', {});
    assert.strictEqual(uncertain.loggedIn, true);
    assert.strictEqual(uncertain.verified, false);
    assert.ok(!h.logs.join('\n').includes('stale-music-u'));
    ok('auth.state detects expired Cookie and invalid account with relogin prompt');
  }

  // 9. 扫码登录后的 Cookie 可用于取流
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/login/qrcode/unikey')) return json({ code: 200, unikey: 'qr-stream-key' });
      if (opts.url.includes('/weapi/login/qrcode/client/login')) {
        return json({ code: 803, message: '授权成功' }, {
          'set-cookie': ['MUSIC_U=qr-stream-cookie; Path=/; HttpOnly', '__csrf=qr-stream-csrf; Path=/'],
        });
      }
      if (opts.url.includes('/weapi/nuser/account/get')) {
        return json({ code: 200, profile: { userId: 9, nickname: '扫码取流用户' } });
      }
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({ code: 200, data: [{ id: 909, url: 'https://cdn.example/qr.mp3', code: 200, fee: 0 }] });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    await withFixedRandom(() => h.plugin.dispatch('auth.qr.create', {}));
    const polled = await withFixedRandom(() => h.plugin.dispatch('auth.qr.poll', { key: 'qr-stream-key' }));
    assert.strictEqual(polled.status, 'authorized');
    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [909] }));
    assert.strictEqual(res['909'].url, 'https://cdn.example/qr.mp3');
    const streamReq = h.requests[h.requests.length - 1];
    assert.ok(streamReq.url.includes('/weapi/song/enhance/player/url/v1'));
    assertContentHeaders(streamReq, 'MUSIC_U=qr-stream-cookie');
    assert.ok(!String(streamReq.headers.Cookie).includes('__remember_me'));
    ok('QR login Cookie is reused for stream.resolve with content headers');
  }

  // 10. Cookie 登录后的 Cookie 可用于取流，且 __remember_me 不会带到取流请求
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/enhance/player/url/v1')) {
        return json({ code: 200, data: [{ id: 1010, url: 'https://cdn.example/cookie.mp3', code: 200, fee: 0 }] });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const login = await h.plugin.dispatch('auth.login.cookie', {
      raw: 'MUSIC_U=cookie-stream-cookie; __remember_me=true; os=pc',
    });
    assert.strictEqual(login.ok, true);
    const res = await withFixedRandom(() => h.plugin.dispatch('stream.resolve', { ids: [1010] }));
    assert.strictEqual(res['1010'].url, 'https://cdn.example/cookie.mp3');
    const req = h.requests[h.requests.length - 1];
    assertContentHeaders(req, 'MUSIC_U=cookie-stream-cookie');
    assert.ok(!String(req.headers.Cookie).includes('__remember_me'));
    assert.ok(!String(req.headers['User-Agent']).includes('NeteaseMusicDesktop/'));
    ok('Cookie login Cookie is reused for stream.resolve without __remember_me');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});