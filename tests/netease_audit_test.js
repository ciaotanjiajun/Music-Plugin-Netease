// 网易云插件全量巡检回归测试：专辑搜索、播客接口、收藏/排序、账号与订阅列表错误校验。
// 运行：node tests/netease_audit_test.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const headerVersion = (fs.readFileSync(pluginPath, 'utf8').match(/@version\s+([^\s*]+)/) || [])[1];
const WEAPI_IV = Buffer.from('0102030405060708');
const COOKIE_STATE = {
  ncm_cookies: JSON.stringify({ MUSIC_U: 'secret-music-u', __csrf: 'csrf-token' }),
  ncm_device_id: 'device-audit-0001',
};

function makePlugin(handler, initialState) {
  const logs = [];
  const requests = [];
  let saved = JSON.parse(JSON.stringify(initialState || COOKIE_STATE));
  global.musicHost = {
    state: JSON.parse(JSON.stringify(initialState || COOKIE_STATE)),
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

(async () => {
  let passed = 0;
  const ok = (name) => { passed++; console.log('PASS', name); };

  // 版本与能力
  {
    const h = makePlugin(async () => { throw new Error('no network expected'); });
    const hs = await h.plugin.dispatch('handshake', {});
    assert.strictEqual(headerVersion, '2026.12.24.10');
    assert.strictEqual(hs.plugin.version, '2026.12.24.10');
    ok('handshake version is 2026.12.24.10');
  }

  // 专辑搜索：真实 search/get type=10，映射专辑并按 page 截断
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/search/get')) {
        const p = decryptWeapiBody(opts.body);
        assert.strictEqual(p.type, '10');
        assert.strictEqual(p.s, '周杰伦');
        assert.strictEqual(p.limit, '2');
        assert.strictEqual(p.offset, '0');
        return json({
          code: 200,
          result: {
            albumCount: 5,
            albums: [
              { id: 101, name: '专辑一', picUrl: 'https://example.invalid/a1.jpg', artist: { name: '歌手一' }, publishTime: 1700000000000 },
              { id: 102, name: '专辑二', picUrl: 'https://example.invalid/a2.jpg', artists: [{ name: '歌手二' }], publishTime: 1700000001000 },
              { id: 103, name: '多出来的专辑' },
              { id: 0, name: '无效专辑' },
              null,
            ],
          },
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const r = await withFixedRandom(() => h.plugin.dispatch('search.albums', { q: '周杰伦', limit: 2, offset: 0 }));
    assert.strictEqual(r.items.length, 2, 'page() must slice to limit');
    assert.deepStrictEqual(r.items.map((a) => a.id), [101, 102]);
    assert.strictEqual(r.items[0].name, '专辑一');
    assert.strictEqual(r.items[0].artistName, '歌手一');
    assert.strictEqual(r.items[0].coverUrl, 'https://example.invalid/a1.jpg');
    assert.strictEqual(r.items[0].publishTimeMs, 1700000000000);
    assert.strictEqual(r.total, 5);
    assert.strictEqual(r.hasMore, true);
    ok('search.albums uses search/get type=10 and maps album list with page limit');
  }

  // 播客搜索：type=1009 固定请求 offset=0，本地按 offset/limit 切片并计算 total/hasMore
  {
    const shows = [1, 2, 3, 4, 5].map((id) => ({
      id, name: '播客' + id, picUrl: 'https://example.invalid/p' + id + '.jpg', desc: '简介' + id,
    }));
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/search/get')) {
        const p = decryptWeapiBody(opts.body);
        assert.strictEqual(p.type, '1009');
        assert.strictEqual(p.limit, '30');
        assert.strictEqual(p.offset, '0', 'podcast search must always request offset=0');
        return json({ code: 200, result: { djRadiosCount: 5, djRadios: shows } });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const r2 = await withFixedRandom(() => h.plugin.dispatch('search.podcastShows', { q: '播客', limit: 2, offset: 2 }));
    assert.deepStrictEqual(r2.items.map((s) => s.id), [3, 4]);
    assert.strictEqual(r2.total, 5);
    assert.strictEqual(r2.hasMore, true);
    const r4 = await withFixedRandom(() => h.plugin.dispatch('search.podcastShows', { q: '播客', limit: 2, offset: 4 }));
    assert.deepStrictEqual(r4.items.map((s) => s.id), [5]);
    assert.strictEqual(r4.hasMore, false);
    ok('search.podcastShows slices fixed 30-item result locally and fills total/hasMore');
  }

  // 播客节目：改走 dj/program/byradio，验证参数与 DTO
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/dj/program/byradio')) {
        const p = decryptWeapiBody(opts.body);
        assert.strictEqual(p.radioId, '1606700983');
        assert.strictEqual(p.limit, '20');
        assert.strictEqual(p.offset, '5');
        assert.strictEqual(p.asc, 'true');
        return json({
          code: 200,
          programs: [{
            id: 77, name: '节目一', coverUrl: 'https://example.invalid/ep.jpg', duration: 360000,
            mainSong: { id: 9001 },
            radio: { id: 1606700983, name: '电台一' },
          }],
        });
      }
      if (opts.url.includes('/weapi/dj/program/1606700983')) {
        throw new Error('must not call legacy dj/program/{radioId}');
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const list = await withFixedRandom(() => h.plugin.dispatch('podcast.episodes', {
      showId: 1606700983, showName: '电台一', limit: 20, offset: 5, asc: true,
    }));
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].showId, 1606700983);
    assert.strictEqual(list[0].song.id, 9001);
    assert.strictEqual(list[0].song.name, '节目一');
    assert.strictEqual(list[0].song.coverUrl, 'https://example.invalid/ep.jpg');
    assert.strictEqual(list[0].song.durationMs, 360000);
    ok('podcast.episodes calls dj/program/byradio and maps real program fields');
  }

  // 最近收听：解包 data.pubDJProgramData，支持 limit 截断与格式异常抛错
  {
    const item = (id, songId, radioId) => ({
      resourceId: id,
      data: {
        pubDJProgramData: {
          id, name: '节目' + id, coverUrl: 'https://example.invalid/v' + id + '.jpg', duration: 1000 * id,
          mainSong: { id: songId },
          radio: { id: radioId, name: '电台' + radioId },
        },
      },
    });
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/api/play-record/voice/list')) {
        return json({ code: 200, data: { list: [item(1, 9001, 71), item(2, 9002, 71), item(3, 9003, 72)] } });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const list = await withFixedRandom(() => h.plugin.dispatch('podcast.recentVoices', { limit: 2 }));
    assert.strictEqual(list.length, 2);
    assert.strictEqual(list[0].showId, 71);
    assert.strictEqual(list[0].showName, '电台71');
    assert.strictEqual(list[0].song.id, 9001);
    assert.strictEqual(list[0].song.name, '节目1');
    assert.strictEqual(list[0].song.coverUrl, 'https://example.invalid/v1.jpg');
    assert.strictEqual(list[0].song.durationMs, 1000);

    const bad = makePlugin(async (opts) => {
      if (opts.url.includes('/api/play-record/voice/list')) return json({ code: 200, data: {} });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => bad.plugin.dispatch('podcast.recentVoices', { limit: 2 })),
      /最近收听响应格式异常/,
    );
    ok('podcast.recentVoices unwraps data.pubDJProgramData, applies limit and rejects malformed payload');
  }

  // 收藏歌单：subscribe t=1 与 unsubscribe 分别调用真实路径
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/playlist/subscribe') && !opts.url.includes('/unsubscribe')) {
        const p = decryptWeapiBody(opts.body);
        assert.deepStrictEqual(p, { id: '473445872', t: 1 });
        return json({ code: 200 });
      }
      if (opts.url.includes('/weapi/playlist/unsubscribe')) {
        const p = decryptWeapiBody(opts.body);
        assert.deepStrictEqual(p, { id: '473445872' });
        return json({ code: 200 });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    await withFixedRandom(() => h.plugin.dispatch('playlist.subscribe', { id: 473445872, t: 1 }));
    await withFixedRandom(() => h.plugin.dispatch('playlist.subscribe', { id: 473445872, t: 0 }));
    assert.ok(!h.requests.some((r) => r.url.includes('/playlist/473445872/subscribe')));
    ok('playlist.subscribe uses playlist/subscribe t=1 and playlist/unsubscribe');
  }

  // 歌单排序：删除后按目标顺序加回并复核；不一致或喜欢的音乐明确报错
  {
    let detailCalls = 0;
    const ops = [];
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/v6/playlist/detail')) {
        detailCalls++;
        const trackIds = detailCalls === 1
          ? [{ id: 1 }, { id: 2 }, { id: 3 }]
          : [{ id: 3 }, { id: 2 }, { id: 1 }];
        return json({
          code: 200,
          playlist: { id: 123, name: '我的歌单', specialType: 0, subscribed: false, trackIds, tracks: trackIds },
        });
      }
      if (opts.url.includes('/weapi/playlist/manipulate/tracks')) {
        const p = decryptWeapiBody(opts.body);
        ops.push(p);
        return json({ code: 200 });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    await withFixedRandom(() => h.plugin.dispatch('playlist.reorder', { pid: 123, ids: [3, 2, 1] }));
    assert.strictEqual(ops.length, 2);
    assert.strictEqual(ops[0].op, 'del');
    assert.strictEqual(ops[0].trackIds, '[1,2,3]');
    assert.strictEqual(ops[1].op, 'add');
    // 实测服务端 add 会反向落盘，插件提交反向顺序以得到目标顺序 [3,2,1]。
    assert.strictEqual(ops[1].trackIds, '[1,2,3]');
    assert.strictEqual(detailCalls, 2);
    assert.ok(h.logs.join('\n').includes('playlist.reorder ok pid=123'));

    const mismatch = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/v6/playlist/detail')) {
        return json({
          code: 200,
          playlist: { id: 123, specialType: 0, subscribed: false, trackIds: [{ id: 1 }, { id: 2 }, { id: 3 }] },
        });
      }
      throw new Error('must not modify on mismatch: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => mismatch.plugin.dispatch('playlist.reorder', { pid: 123, ids: [1, 2, 4] })),
      /不一致/,
    );

    const liked = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/v6/playlist/detail')) {
        return json({
          code: 200,
          playlist: { id: 123, specialType: 5, subscribed: false, trackIds: [{ id: 1 }, { id: 2 }] },
        });
      }
      throw new Error('must not modify liked playlist: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => liked.plugin.dispatch('playlist.reorder', { pid: 123, ids: [2, 1] })),
      /不支持/,
    );
    ok('playlist.reorder performs verified real reorder and rejects mismatched/special playlists');
  }

  // 收藏歌手 / 专辑：ID 别名、无效 ID、接口失败与未登录错误
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/artist/sublist')) {
        return json({
          code: 200,
          data: [
            { id: 11, name: '歌手A' },
            { artistId: 12, name: '歌手B' },
            { id: 0, name: '无效歌手' },
            null,
          ],
        });
      }
      if (opts.url.includes('/weapi/album/sublist')) {
        return json({
          code: 200,
          data: [
            { id: 21, name: '专辑A', artist: { name: '歌手A' }, publishTime: 1700000000000 },
            { albumId: 22, name: '专辑B', artists: [{ name: '歌手B' }] },
          ],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const artists = await withFixedRandom(() => h.plugin.dispatch('user.subscribedArtists', { limit: 30, offset: 0 }));
    assert.deepStrictEqual(artists.map((a) => a.id), [11, 12]);
    const albums = await withFixedRandom(() => h.plugin.dispatch('user.subscribedAlbums', { limit: 30, offset: 0 }));
    assert.deepStrictEqual(albums.map((a) => a.id), [21, 22]);
    assert.strictEqual(albums[1].artistName, '歌手B');

    const bad = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/artist/sublist')) return json({ code: 200 });
      if (opts.url.includes('/weapi/album/sublist')) return json({ code: 200, data: 'bad' });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => bad.plugin.dispatch('user.subscribedArtists', {})),
      /收藏的歌手响应格式异常/,
    );
    await assert.rejects(
      () => withFixedRandom(() => bad.plugin.dispatch('user.subscribedAlbums', {})),
      /收藏的专辑响应格式异常/,
    );

    const onlyInvalid = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/artist/sublist')) return json({ code: 200, data: [{ id: 0, name: '无 ID' }] });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => onlyInvalid.plugin.dispatch('user.subscribedArtists', {})),
      /缺少有效 ID/,
    );

    const noLogin = makePlugin(async () => { throw new Error('no network expected'); }, {});
    await assert.rejects(
      () => noLogin.plugin.dispatch('user.subscribedArtists', {}),
      /未登录/,
    );
    assert.strictEqual(noLogin.requests.length, 0);
    ok('user.subscribedArtists/Albums validate IDs, malformed payload and login state');
  }

  // 歌手/专辑详情与等级：缺失主体时抛错，不返回 id=0 空对象或 Lv.0
  {
    const bad = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/v1/artist/1')) return json({ code: 200, hotSongs: [] });
      if (opts.url.includes('/weapi/v1/album/2')) return json({ code: 200 });
      if (opts.url.includes('/weapi/v1/artist/songs')) return json({ code: 200, total: 0 });
      if (opts.url.includes('/weapi/user/level')) return json({ code: 200, data: {} });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(() => withFixedRandom(() => bad.plugin.dispatch('artist.detail', { id: 1 })), /缺少歌手信息/);
    await assert.rejects(() => withFixedRandom(() => bad.plugin.dispatch('album.detail', { id: 2 })), /缺少专辑信息/);
    await assert.rejects(() => withFixedRandom(() => bad.plugin.dispatch('artist.songs', { id: 1 })), /响应格式异常/);
    await assert.rejects(() => withFixedRandom(() => bad.plugin.dispatch('user.level', {})), /缺少等级数据/);
    ok('artist/album detail, artist songs and user.level reject malformed success payloads');
  }

  // user.detail：本人听歌量用 user/level 补真实值；其他用户不伪造；最近播放失败带错误标记
  {
    const self = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/detail/42')) {
        return json({ code: 200, profile: { userId: 42, nickname: '本人', follows: 1, followeds: 2, eventCount: 3, birthday: 1100620800000, province: 440000, city: 442000 } });
      }
      if (opts.url.includes('/weapi/user/level')) {
        return json({ code: 200, data: { userId: 42, level: 9, progress: 0.4, nowPlayCount: 5272, nextPlayCount: 12000 } });
      }
      if (opts.url.includes('/api/v1/record/recent/song')) {
        return json({ code: 200, data: { list: [{ data: { id: 9, name: '最近', ar: [{ name: '歌手' }], al: { name: '专辑' }, dt: 1234 } }] } });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const d = await withFixedRandom(() => self.plugin.dispatch('user.detail', { uid: 42 }));
    assert.strictEqual(d.listenSongs, 5272);
    assert.strictEqual(d.recentSongs.length, 1);
    assert.strictEqual(d.recentSongsFailed, undefined);

    const other = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/detail/99')) {
        return json({ code: 200, profile: { userId: 99, nickname: '他人', follows: 1, followeds: 2, eventCount: 3 } });
      }
      if (opts.url.includes('/weapi/user/level')) {
        return json({ code: 200, data: { userId: 42, level: 9, nowPlayCount: 5272 } });
      }
      if (opts.url.includes('/api/v1/record/recent/song')) {
        return json({ code: 500, msg: 'recent boom' });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    const d2 = await withFixedRandom(() => other.plugin.dispatch('user.detail', { uid: 99 }));
    assert.strictEqual(d2.listenSongs, null, 'must not use another account level as this user listenSongs');
    assert.deepStrictEqual(d2.recentSongs, []);
    assert.strictEqual(d2.recentSongsFailed, true);
    assert.ok(d2.recentSongsError.includes('recent boom'));
    assert.ok(other.logs.join('\n').includes('user.detail recentSongs failed uid=99 code=500'));
    assert.ok(!other.logs.join('\n').includes('secret-music-u'));
    ok('user.detail fills real self listenSongs, avoids fabricating other users, and marks recent failure');
  }

  // playlist.user 响应缺少 playlist 数组时抛错，不返回空数组冒充真实空歌单
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/playlist')) return json({ code: 200 });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => withFixedRandom(() => h.plugin.dispatch('playlist.user', { uid: 42 })),
      /歌单列表响应格式异常/,
    );
    ok('playlist.user rejects malformed success response instead of returning []');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});