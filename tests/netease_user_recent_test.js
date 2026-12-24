// 网易云插件 user.detail 最近播放与 user.level 听歌量离线测试。
// 运行：node tests/netease_user_recent_test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const COOKIE_STATE = { ncm_cookies: JSON.stringify({ MUSIC_U: 'secret-cookie-value', __csrf: 'csrf-token' }) };

function makePlugin(handler) {
  const logs = [];
  const urls = [];
  let saved = JSON.parse(JSON.stringify(COOKIE_STATE));
  global.musicHost = {
    state: JSON.parse(JSON.stringify(COOKIE_STATE)),
    platform: 'windows',
    appVersion: '2026.12.24',
    async request(opts) {
      urls.push(opts.url);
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
  return { plugin, logs, urls, get saved() { return saved; } };
}

const json = (body) => ({ status: 200, headers: {}, body });

const detailResp = (overrides) => Object.assign({
  code: 200,
  profile: {
    userId: 42,
    nickname: 'Tester',
    avatarUrl: 'https://example.invalid/avatar.jpg',
    signature: 'hello',
    follows: 11,
    followeds: 22,
    eventCount: 33,
    province: 440000,
    city: 442000,
  },
  listenedSongs: [{ id: 999, name: '旧字段不应冒充最近播放' }],
}, overrides || {});

const track = (id, name) => ({
  id,
  name,
  ar: [{ id: id * 10, name: '歌手' + id }],
  al: { id: id * 100, name: '专辑' + id, picUrl: 'https://example.invalid/' + id + '.jpg' },
  dt: 180000 + id,
});

(async () => {
  let passed = 0;
  const ok = (name) => { passed++; console.log('PASS', name); };

  // 版本号与 handshake 一致
  {
    const h = makePlugin(async () => { throw new Error('no network expected'); });
    const hs = await h.plugin.dispatch('handshake', {});
    assert.strictEqual(headerVersion, '2026.12.24.10', 'unexpected header version: ' + headerVersion);
    assert.strictEqual(hs.plugin.version, '2026.12.24.10');
    ok('handshake version is 2026.12.24.10');
  }

  // 1. 解析 data / songInfo / 歌曲对象本身；过滤空 id；按 id 去重并保持最近播放顺序
  {
    const handler = async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/user/detail/42')) return json(detailResp({ profile: Object.assign({}, detailResp().profile, { listenSongs: 4321 }) }));
      if (u.includes('/api/v1/record/recent/song')) {
        assert.ok(String(opts.body || '').includes('params='), 'recent request should be weapi encrypted');
        assert.ok(String(opts.body || '').includes('encSecKey='), 'recent request should include encSecKey');
        return json({
          code: 200,
          data: {
            total: 99,
            list: [
              { resourceId: 3, playTime: 300, data: { id: 3, name: '数据形态', ar: [{ id: 31, name: '歌手三' }], al: { id: 301, name: '专辑三', picUrl: 'https://example.invalid/3.jpg' }, dt: 180003 } },
              { resourceId: 1, playTime: 200, songInfo: { id: 1, name: 'songInfo形态', artists: [{ id: 11, name: '歌手一' }], album: { id: 101, name: '专辑一', picUrl: 'https://example.invalid/1.jpg' }, duration: 180001 } },
              { id: 2, name: '歌曲对象形态', ar: [{ id: 21, name: '歌手二' }], al: { id: 201, name: '专辑二', picUrl: 'https://example.invalid/2.jpg' }, dt: 180002 },
              { data: { id: 3, name: '重复的三' } },
              { data: { id: 0, name: '空 ID' } },
              { id: '', name: '空字符串 ID' },
              { songInfo: { name: '无 ID' } },
              { id: -5, name: '负数 ID' },
              null,
              'not-an-object',
            ],
          },
        });
      }
      throw new Error('unexpected request: ' + u);
    };
    const h = makePlugin(handler);
    const detail = await h.plugin.dispatch('user.detail', { uid: 42 });
    assert.strictEqual(detail.userId, 42);
    assert.strictEqual(detail.nickname, 'Tester');
    assert.strictEqual(detail.listenSongs, 4321);
    assert.deepStrictEqual(detail.recentSongs.map((t) => t.id), [3, 1, 2], 'recent songs order/dedupe/filter');
    assert.deepStrictEqual(detail.recentSongs.map((t) => t.name), ['数据形态', 'songInfo形态', '歌曲对象形态']);
    assert.strictEqual(detail.recentSongs[0].artists[0].name, '歌手三');
    assert.strictEqual(detail.recentSongs[0].albumName, '专辑三');
    assert.strictEqual(detail.recentSongs[0].coverUrl, 'https://example.invalid/3.jpg');
    assert.strictEqual(detail.recentSongs[0].durationMs, 180003);
    assert.strictEqual(detail.recentSongs[1].artists[0].name, '歌手一');
    assert.strictEqual(detail.recentSongs[1].albumName, '专辑一');
    assert.strictEqual(detail.recentSongs[2].durationMs, 180002);
    assert.ok(!detail.recentSongs.some((t) => t.id === 999), 'listenedSongs must not be used as recentSongs');
    assert.ok(h.urls[0].includes('/weapi/user/detail/42'));
    assert.ok(h.urls[1].includes('/api/v1/record/recent/song'));
    ok('recent songs parse data/songInfo/direct, filter empty ids, dedupe and keep order');
  }

  // 2. 默认 limit 30（接口可能返回更多，本地按 limit 截断）
  {
    const list = [];
    for (let id = 1; id <= 40; id++) list.push({ data: track(1000 + id, '曲目' + id) });
    const handler = async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/user/detail/42')) return json(detailResp());
      if (u.includes('/api/v1/record/recent/song')) return json({ code: 200, data: { total: 40, list } });
      throw new Error('unexpected request: ' + u);
    };
    const h = makePlugin(handler);
    const detail = await h.plugin.dispatch('user.detail', { uid: 42 });
    assert.strictEqual(detail.recentSongs.length, 30);
    assert.strictEqual(detail.recentSongs[0].id, 1001);
    assert.strictEqual(detail.recentSongs[29].id, 1030);
    ok('recent songs default limit 30 keeps the most recent 30 items');
  }

  // 3. 主路径 404 时回退 /api/play-record/song/list
  {
    const handler = async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/user/detail/42')) return json(detailResp());
      if (u.includes('/api/v1/record/recent/song')) return json({ code: 404, msg: '接口未找到！' });
      if (u.includes('/api/play-record/song/list')) {
        return json({ code: 200, data: { total: 1, list: [{ data: track(7, '回退曲') }] } });
      }
      throw new Error('unexpected request: ' + u);
    };
    const h = makePlugin(handler);
    const detail = await h.plugin.dispatch('user.detail', { uid: 42 });
    assert.deepStrictEqual(detail.recentSongs.map((t) => t.id), [7]);
    assert.strictEqual(detail.recentSongs[0].name, '回退曲');
    assert.strictEqual(h.urls.filter((u) => u.includes('/api/v1/record/recent/song')).length, 1);
    assert.strictEqual(h.urls.filter((u) => u.includes('/api/play-record/song/list')).length, 1);
    assert.ok(h.logs.some((m) => m.includes('fallback /api/play-record/song/list')));
    ok('falls back to /api/play-record/song/list when legacy recent endpoint returns 404');
  }

  // 3. 最近播放接口失败时记录日志、返回空 recentSongs，不影响 user.detail
  {
    let recentCalls = 0;
    const handler = async (opts) => {
      const u = opts.url;
      if (u.includes('/weapi/user/detail/42')) return json(detailResp());
      if (u.includes('/api/v1/record/recent/song')) {
        recentCalls++;
        return json({ code: 500, msg: '服务异常' });
      }
      throw new Error('unexpected request: ' + u);
    };
    const h = makePlugin(handler);
    const detail = await h.plugin.dispatch('user.detail', { uid: 42 });
    assert.strictEqual(recentCalls, 1);
    assert.strictEqual(detail.userId, 42);
    assert.strictEqual(detail.nickname, 'Tester');
    assert.deepStrictEqual(detail.recentSongs, []);
    const joined = h.logs.join('\n');
    assert.ok(joined.includes('user.detail recentSongs failed uid=42 code=500'), 'failure should be logged');
    assert.ok(!joined.includes('secret-cookie-value'), 'log must not leak cookie');
    assert.ok(!joined.includes('MUSIC_U='), 'log must not print cookie');
    ok('recent songs failure is logged and degrades to empty without failing user.detail');
  }

  // 4. user.level 的 listenSongs 使用真实字段，不用假数据
  {
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/level')) {
        return json({ code: 200, data: { level: 9, progress: 0.439, nextPlayCount: 12000, nowPlayCount: 5272 } });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const level = await h.plugin.dispatch('user.level', {});
    assert.strictEqual(level.level, 9);
    assert.strictEqual(level.listenSongs, 5272);
    assert.strictEqual(level.nextPlayCount, 12000);

    const h2 = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/level')) {
        return json({ code: 200, data: { level: 8, listenSongs: 6000, nowPlayCount: 5272, nextPlayCount: 9000 } });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const level2 = await h2.plugin.dispatch('user.level', {});
    assert.strictEqual(level2.listenSongs, 6000);
    ok('user.level listenSongs uses real API count (listenSongs / nowPlayCount)');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});