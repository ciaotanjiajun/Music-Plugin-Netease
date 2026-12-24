// 网易云插件「我喜欢的」链路兜底与歌单参数离线回归测试。
// 运行：node tests/netease_liked_test.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const WEAPI_IV = Buffer.from('0102030405060708');
const COOKIE_STATE = {
  ncm_cookies: JSON.stringify({ MUSIC_U: 'secret-music-u', __csrf: 'csrf-token' }),
  ncm_device_id: 'device-test-0001',
};

function makePlugin(handler) {
  const logs = [];
  const requests = [];
  let saved = JSON.parse(JSON.stringify(COOKIE_STATE));
  global.musicHost = {
    state: JSON.parse(JSON.stringify(COOKIE_STATE)),
    platform: 'windows',
    appVersion: '2026.12.24',
    async request(opts) {
      requests.push(opts);
      const resp = await handler(opts);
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

const json = (body) => ({ status: 200, headers: {}, body });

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

const LIKED_PLAYLIST_RAW = {
  id: 703,
  name: 'Tester喜欢的音乐',
  subscribed: null,
  specialType: 5,
  userId: 42,
  trackCount: 3,
};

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

  // 2. song/like/get 成功时直接返回 ids，过滤无效项并去重
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/song/like/get')) {
        return json({ code: 200, ids: [5, '3', 5, 0, -1, null, '', 8] });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const ids = await withFixedRandom(() => h.plugin.dispatch('playlist.likedIds', { uid: 42 }));
    assert.deepStrictEqual(ids, [5, 3, 8]);
    assert.strictEqual(h.requests.length, 1);
    assert.deepStrictEqual(decryptWeapiBody(h.requests[0].body), { uid: '42' });
    ok('song/like/get success returns normalized ids without fallback');
  }

  // 3. song/like/get 返回空时回退 user/playlist，按真实 subscribed:null + specialType:5 识别喜欢歌单
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 200, ids: [] });
      if (u.includes('/weapi/user/playlist')) {
        return json({
          code: 200,
          playlist: [
            { id: 901, name: '别人喜欢的音乐', subscribed: true, specialType: 5, userId: 99, trackCount: 5 },
            { id: 702, name: 'Tester的歌单', subscribed: null, specialType: 300, userId: 42, trackCount: 1 },
            LIKED_PLAYLIST_RAW,
          ],
        });
      }
      if (u.includes('/weapi/v6/playlist/detail')) {
        return json({
          code: 200,
          playlist: {
            id: 703,
            name: LIKED_PLAYLIST_RAW.name,
            trackIds: [{ id: 10 }, { id: 11 }, { id: 10 }, { id: 12 }, { id: 0 }],
            tracks: [{ id: 10 }, { id: 11 }, { id: 12 }],
          },
        });
      }
      throw new Error('unexpected request: ' + u);
    });
    const ids = await withFixedRandom(() => h.plugin.dispatch('playlist.likedIds', { uid: 42 }));
    assert.deepStrictEqual(ids, [10, 11, 12]);
    assert.strictEqual(h.requests.length, 3);
    assert.ok(h.requests[1].url.includes('/weapi/user/playlist'));
    assert.deepStrictEqual(decryptWeapiBody(h.requests[1].body), {
      uid: '42', limit: '100', offset: '0', includeVideo: 'true',
    });
    assert.ok(h.requests[2].url.includes('/weapi/v6/playlist/detail'));
    assert.deepStrictEqual(decryptWeapiBody(h.requests[2].body), {
      id: '703', n: '100000', s: '8',
    });
    const logs = h.logs.join('\n');
    assert.ok(logs.includes('song/like/get empty ids'));
    assert.ok(logs.includes('fallback liked playlist uid=42 playlistId=703'));
    assert.ok(!logs.includes('别人喜欢的音乐'));
    assert.ok(!logs.includes('secret-music-u'), 'log must not leak Cookie');
    ok('empty song/like/get falls back to own liked playlist and playlist track ids');
  }

  // 4. 存在 subscribed=false 时优先于 subscribed:null 的候选歌单
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 200, ids: [] });
      if (u.includes('/weapi/user/playlist')) {
        return json({
          code: 200,
          playlist: [
            { id: 801, name: '同名收藏', subscribed: true, specialType: 5, userId: 42, trackCount: 2 },
            { id: 802, name: 'Tester喜欢的音乐', subscribed: null, specialType: 5, userId: 42, trackCount: 2 },
            { id: 803, name: 'Tester喜欢的音乐', subscribed: false, specialType: 300, userId: 42, trackCount: 2 },
          ],
        });
      }
      if (u.includes('/weapi/v6/playlist/detail')) {
        return json({ code: 200, playlist: { id: 803, tracks: [{ id: 31 }, { id: 32 }] } });
      }
      throw new Error('unexpected request: ' + u);
    });
    const ids = await withFixedRandom(() => h.plugin.dispatch('playlist.likedIds', { uid: 42 }));
    assert.deepStrictEqual(ids, [31, 32]);
    assert.strictEqual(decryptWeapiBody(h.requests[2].body).id, '803');
    ok('liked playlist selection prefers subscribed=false and excludes subscribed=true');
  }

  // 5. song/like/get 失败时回退，且日志保留原始错误码与文案；详情只有 tracks 也能取 ids
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 500, msg: 'like service boom' });
      if (u.includes('/weapi/user/playlist')) {
        return json({ code: 200, playlist: [LIKED_PLAYLIST_RAW] });
      }
      if (u.includes('/weapi/v6/playlist/detail')) {
        return json({
          code: 200,
          playlist: { id: 703, tracks: [{ id: 21 }, { id: 22 }, { id: 21 }, { id: 0 }] },
        });
      }
      throw new Error('unexpected request: ' + u);
    });
    const ids = await h.plugin.dispatch('playlist.likedIds', { uid: 42 });
    assert.deepStrictEqual(ids, [21, 22]);
    const logs = h.logs.join('\n');
    assert.ok(logs.includes('song/like/get failed uid=42 code=500'));
    assert.ok(logs.includes('like service boom'));
    assert.ok(logs.includes('fallback playlist detail ok playlistId=703 count=2'));
    assert.ok(!logs.includes('secret-music-u'));
    ok('failed song/like/get logs raw code/msg and falls back to liked playlist detail');
  }

  // 6. 回退找不到自己的喜欢歌单时抛错，不返回空数组
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 200, ids: [] });
      if (u.includes('/weapi/user/playlist')) {
        return json({
          code: 200,
          playlist: [
            { id: 901, name: '别人喜欢的音乐', subscribed: true, userId: 99, trackCount: 5 },
            { id: 902, name: '普通歌单', subscribed: false, userId: 42, trackCount: 5 },
            { id: 903, name: '别人喜欢的音乐', subscribed: null, userId: 99, trackCount: 5 },
          ],
        });
      }
      throw new Error('unexpected request: ' + u);
    });
    await assert.rejects(
      () => h.plugin.dispatch('playlist.likedIds', { uid: 42 }),
      (e) => Number(e.code) === -1 && /获取喜欢歌曲失败/.test(e.message) && /未找到/.test(e.message),
    );
    assert.strictEqual(h.requests.length, 2, 'must not request playlist detail without a liked playlist');
    assert.ok(h.logs.join('\n').includes('liked playlist not found uid=42'));
    ok('missing liked playlist throws explicit error instead of returning []');
  }

  // 7. song/like/get 与 user/playlist 都失败时抛错并写日志，不返回空数组
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 301, msg: '需要登录' });
      if (u.includes('/weapi/user/playlist')) return json({ code: 301, msg: '需要登录' });
      throw new Error('unexpected request: ' + u);
    });
    await assert.rejects(
      () => h.plugin.dispatch('playlist.likedIds', { uid: 42 }),
      (e) => Number(e.code) === 301 && /获取喜欢歌曲失败/.test(e.message) && /登录/.test(e.message),
    );
    const logs = h.logs.join('\n');
    assert.ok(logs.includes('song/like/get failed uid=42 code=301'));
    assert.ok(logs.includes('fallback user/playlist failed uid=42 code=301'));
    assert.ok(!logs.includes('secret-music-u'));
    ok('both liked endpoints failing throws explicit login error and logs both failures');
  }

  // 8. 喜欢歌单详情失败时抛错，不返回空数组
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 200, ids: [] });
      if (u.includes('/weapi/user/playlist')) {
        return json({ code: 200, playlist: [LIKED_PLAYLIST_RAW] });
      }
      if (u.includes('/weapi/v6/playlist/detail')) return json({ code: 500, msg: 'detail boom' });
      throw new Error('unexpected request: ' + u);
    });
    await assert.rejects(
      () => h.plugin.dispatch('playlist.likedIds', { uid: 42 }),
      (e) => Number(e.code) === 500 && /获取喜欢歌曲失败/.test(e.message),
    );
    assert.ok(h.logs.join('\n').includes('fallback playlist detail failed playlistId=703 code=500'));
    ok('liked playlist detail failure throws explicit error instead of []');
  }

  // 9. 喜欢歌单详情成功且确实为空时才返回 []
  {
    const h = makePlugin(async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/song/like/get')) return json({ code: 200, ids: [] });
      if (u.includes('/weapi/user/playlist')) {
        return json({ code: 200, playlist: [Object.assign({}, LIKED_PLAYLIST_RAW, { trackCount: 0 })] });
      }
      if (u.includes('/weapi/v6/playlist/detail')) {
        return json({ code: 200, playlist: { id: 703, trackIds: [], tracks: [] } });
      }
      throw new Error('unexpected request: ' + u);
    });
    const ids = await h.plugin.dispatch('playlist.likedIds', { uid: 42 });
    assert.deepStrictEqual(ids, []);
    assert.ok(h.logs.join('\n').includes('fallback playlist detail ok playlistId=703 count=0'));
    ok('confirmed empty liked playlist detail returns []');
  }

  // 10. playlist.user 缺省 limit / offset 时发送可用默认值，不发送 "undefined"
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/playlist')) {
        return json({
          code: 200,
          playlist: [{ id: 1, name: '我的歌单', subscribed: false, userId: 42, trackCount: 1 }],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const list = await withFixedRandom(() => h.plugin.dispatch('playlist.user', { uid: 42 }));
    assert.strictEqual(list.length, 1);
    const body = decryptWeapiBody(h.requests[0].body);
    assert.strictEqual(body.limit, '100');
    assert.strictEqual(body.offset, '0');
    assert.strictEqual(body.uid, '42');
    assert.ok(!JSON.stringify(body).includes('undefined'));
    ok('playlist.user missing limit/offset uses service defaults 100/0');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});