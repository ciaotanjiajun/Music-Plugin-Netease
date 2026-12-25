// 网易云插件歌单语义 kind 与分区能力离线回归测试。
// 运行：node tests/netease_playlist_kind_test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const COOKIE_STATE = {
  ncm_cookies: JSON.stringify({ MUSIC_U: 'secret-music-u', __csrf: 'csrf-token' }),
  ncm_device_id: 'device-test-0001',
};

function makePlugin(handler) {
  global.musicHost = {
    state: JSON.parse(JSON.stringify(COOKIE_STATE)),
    platform: 'windows',
    appVersion: '2026.12.25',
    async request(opts) {
      const resp = await handler(opts);
      if (!resp) throw new Error('unexpected request: ' + opts.url);
      return {
        status: resp.status === undefined ? 200 : resp.status,
        headers: resp.headers || {},
        body: typeof resp.body === 'string' ? resp.body : JSON.stringify(resp.body || {}),
      };
    },
    saveState() {},
    log() {},
  };
  delete require.cache[require.resolve(pluginPath)];
  return require(pluginPath);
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

(async () => {
  let passed = 0;
  const ok = (name) => { passed++; console.log('PASS', name); };

  // 能力声明与版本号一致
  {
    const plugin = makePlugin(async () => { throw new Error('no network expected'); });
    const hs = await plugin.dispatch('handshake', {});
    assert.strictEqual(headerVersion, '2026.12.25.1');
    assert.strictEqual(hs.plugin.version, '2026.12.25.1');
    for (const cap of [
      'playlist.sections',
      'playlist.liked',
      'playlist.created',
      'playlist.collected',
    ]) {
      assert.ok(hs.capabilities.includes(cap), 'missing capability ' + cap);
    }
    ok('handshake exposes explicit playlist section capabilities');
  }

  // playlist.user 返回规范 kind：specialType=5 -> liked；subscribed 或他人歌单 -> collected；其余 -> created
  {
    const raw = [
      { id: 11, name: '被改名的喜欢', subscribed: false, specialType: 5, userId: 42, trackCount: 3 },
      { id: 12, name: '我喜欢的歌单', subscribed: false, userId: 42, trackCount: 2 },
      { id: 13, name: '收藏的他人歌单', subscribed: true, userId: 99, creator: { userId: 99 }, trackCount: 5 },
      { id: 14, name: '未标 subscribed 的他人歌单', subscribed: false, userId: 99, creator: { userId: 99 }, trackCount: 1 },
    ];
    const plugin = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/playlist')) return json({ code: 200, playlist: raw });
      throw new Error('unexpected request: ' + opts.url);
    });
    const list = await withFixedRandom(() => plugin.dispatch('playlist.user', { uid: 42, limit: 100, offset: 0 }));
    assert.deepStrictEqual(list.map((p) => [p.id, p.kind]), [
      [11, 'liked'],
      [12, 'created'],
      [13, 'collected'],
      [14, 'collected'],
    ]);
    ok('playlist.user emits canonical kind instead of relying on playlist names');
  }

  // playlist.get 详情也要带 kind，避免直接打开详情时丢失语义
  {
    const plugin = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/v6/playlist/detail')) {
        return json({
          code: 200,
          playlist: {
            id: 21,
            name: '改名后的喜欢',
            subscribed: false,
            specialType: 5,
            creator: { nickname: '测试账号' },
            tracks: [],
          },
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const detail = await withFixedRandom(() => plugin.dispatch('playlist.get', { id: 21 }));
    assert.strictEqual(detail.info.kind, 'liked');
    ok('playlist.get preserves canonical kind');
  }

  console.log('SUMMARY: passed=' + passed + ', failed=0');
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});