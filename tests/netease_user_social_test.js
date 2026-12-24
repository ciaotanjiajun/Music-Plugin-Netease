// 网易云插件 user.follows / user.followers / user.events 离线测试。
// 运行：node tests/netease_user_social_test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const pluginPath = path.join(__dirname, '..', 'plugins', 'netease', 'plugin.js');
const source = fs.readFileSync(pluginPath, 'utf8');
const headerVersion = (source.match(/@version\s+([^\s*]+)/) || [])[1];
const COOKIE_STATE = { ncm_cookies: JSON.stringify({ MUSIC_U: 'secret-cookie-value', __csrf: 'csrf-token' }) };

function makePlugin(handler, initialState) {
  const logs = [];
  const urls = [];
  const state = initialState || COOKIE_STATE;
  let saved = JSON.parse(JSON.stringify(state));
  global.musicHost = {
    state: JSON.parse(JSON.stringify(state)),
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

(async () => {
  let passed = 0;
  const ok = (name) => { passed++; console.log('PASS', name); };

  // 版本与 capabilities
  {
    const h = makePlugin(async () => { throw new Error('no network expected'); });
    const hs = await h.plugin.dispatch('handshake', {});
    assert.strictEqual(headerVersion, '2026.12.24.10');
    assert.strictEqual(hs.plugin.version, '2026.12.24.10');
    for (const cap of [
      'user.follows', 'user.followers', 'user.events',
      'user.subscribedArtists', 'user.subscribedAlbums',
      'recommend.daily', 'fm', 'auth',
    ]) {
      assert.ok(hs.capabilities.includes(cap), 'missing capability: ' + cap);
    }
    const headerCaps = (source.match(/@capabilities\s+([^\n*]+)/) || [])[1] || '';
    for (const cap of ['user.follows', 'user.followers', 'user.events']) {
      assert.ok(headerCaps.includes(cap), 'missing header capability: ' + cap);
    }
    ok('handshake declares social capabilities and keeps subscribed capabilities');
  }

  // user.follows 正常返回、过滤非对象、映射 SourceUserInfo
  {
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/getfollows/42')) {
        return json({
          code: 200,
          follow: [
            {
              userId: 7, nickname: '关注的人', avatarUrl: 'https://example.invalid/u7.jpg',
              signature: '签名', follows: 11, followeds: 12, eventCount: 13,
              province: 440000, city: 442000,
            },
            null,
            'not-an-object',
            [1, 2],
          ],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.follows', { uid: 42, limit: 30, offset: 0 });
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].userId, 7);
    assert.strictEqual(list[0].nickname, '关注的人');
    assert.strictEqual(list[0].follows, 11);
    assert.strictEqual(list[0].followeds, 12);
    assert.strictEqual(list[0].eventCount, 13);
    ok('user.follows returns filtered real list mapped to SourceUserInfo');
  }

  // user.follows 空列表只在接口成功且 follow: [] 时返回 []
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfollows/42')) return json({ code: 200, follow: [] });
      throw new Error('unexpected request: ' + opts.url);
    });
    const list = await h.plugin.dispatch('user.follows', { uid: 42 });
    assert.deepStrictEqual(list, []);
    ok('user.follows success with empty list returns []');
  }

  // user.follows 错误码抛错，不返回空数组
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfollows/42')) {
        return json({ code: 301, msg: '需要登录' });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => h.plugin.dispatch('user.follows', { uid: 42 }),
      (e) => String(e.message).includes('需要登录') || /登录/.test(String(e.message)),
    );
    ok('user.follows throws on API error code instead of returning []');
  }

  // user.follows 响应缺少 follow 数组时抛错
  {
    const h = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfollows/42')) return json({ code: 200 });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(() => h.plugin.dispatch('user.follows', { uid: 42 }), /关注列表响应格式异常/);
    ok('user.follows rejects malformed success payload');
  }

  // user.followers 游标分页、offset 本地换算、去重、过滤与映射
  {
    let pageCalls = 0;
    const user = (id, name) => ({
      userId: id, nickname: name, avatarUrl: 'https://example.invalid/' + id + '.jpg',
      signature: 'sig' + id, follows: id, followeds: id + 1, eventCount: id + 2,
      time: 1000 - id,
    });
    const page1 = [null, 'bad', user(1, '粉丝一'), user(2, '粉丝二'), user(3, '粉丝三')];
    const page2 = [user(3, '重复粉丝三'), [1], user(4, '粉丝四'), user(5, '粉丝五')];
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/getfolloweds/42')) {
        pageCalls++;
        if (pageCalls === 1) return json({ code: 200, followeds: page1, more: true, size: 5 });
        if (pageCalls === 2) return json({ code: 200, followeds: page2, more: false, size: 5 });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.followers', { uid: 42, limit: 3, offset: 2 });
    assert.strictEqual(pageCalls, 2, 'should use cursor pagination for offset > 0');
    assert.deepStrictEqual(list.map((u) => u.userId), [3, 4, 5]);
    assert.strictEqual(list[0].nickname, '粉丝三');
    assert.strictEqual(list[0].follows, 3);
    assert.strictEqual(list[0].followeds, 4);
    assert.strictEqual(list[0].eventCount, 5);
    assert.ok(h.urls.every((u) => u.includes('/weapi/user/getfolloweds/42')));
    ok('user.followers paginates with cursor, applies offset/limit locally, dedupes and filters');
  }

  // user.followers 主路径 404 时回退 /user/followeds
  {
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/getfolloweds/42')) {
        return json({ code: 404, msg: '接口未找到！' });
      }
      if (opts.url.includes('/weapi/user/followeds/42')) {
        return json({
          code: 200, more: false,
          followeds: [{
            userId: 99, nickname: '回退粉丝', avatarUrl: '', signature: '',
            follows: 1, followeds: 2, eventCount: 3,
          }],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.followers', { uid: 42, limit: 30, offset: 0 });
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].userId, 99);
    assert.strictEqual(list[0].nickname, '回退粉丝');
    assert.strictEqual(h.urls.filter((u) => u.includes('/weapi/user/getfolloweds/42')).length, 1);
    assert.strictEqual(h.urls.filter((u) => u.includes('/weapi/user/followeds/42')).length, 1);
    ok('user.followers falls back to /user/followeds when primary endpoint returns 404');
  }

  // user.followers 成功空列表、错误码、Cookie 失效与格式异常
  {
    const empty = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfolloweds/42')) {
        return json({ code: 200, followeds: [], more: false, size: 0 });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    assert.deepStrictEqual(
      await empty.plugin.dispatch('user.followers', { uid: 42 }),
      [],
    );

    const failed = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfolloweds/42')) {
        return json({ code: 301, msg: '需要登录' });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => failed.plugin.dispatch('user.followers', { uid: 42 }),
      (e) => /登录/.test(String(e.message)),
    );
    assert.strictEqual(failed.urls.filter((u) => u.includes('/weapi/user/getfolloweds/42')).length, 1,
      'auth error must not trigger alternate route fallback');

    const malformed = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/getfolloweds/42')) return json({ code: 200 });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => malformed.plugin.dispatch('user.followers', { uid: 42 }),
      /粉丝列表响应格式异常/,
    );

    const loggedOut = makePlugin(async () => {
      throw new Error('no network expected without login');
    }, {});
    await assert.rejects(
      () => loggedOut.plugin.dispatch('user.followers', { uid: 42 }),
      (e) => /未登录|登录/.test(String(e.message)),
    );
    assert.strictEqual(loggedOut.urls.length, 0);
    ok('user.followers returns [] only on successful empty list, throws on errors and malformed payload');
  }

  // user.events 分页（offset 不直接当 lasttime）、去重、歌曲/歌单分享拼接与图片映射
  {
    const ev1 = { id: 1001, type: 57, eventTime: 1001, json: JSON.stringify({ msg: '第一条' }) };
    const ev2 = { id: 1002, type: 57, eventTime: 1002, json: JSON.stringify({ msg: '第二条' }) };
    const ev3 = {
      id: 1003, type: 18, eventTime: 1766404359860,
      json: JSON.stringify({
        msg: '听歌随想',
        song: { name: 'リテラチュア', artists: [{ name: '上田麗奈' }, { name: '歌手B' }] },
      }),
      pics: [
        { originUrl: 'https://example.invalid/song.jpg', squareUrl: 'https://example.invalid/song-square.jpg' },
        { originUrl: '' },
        'https://example.invalid/raw.jpg',
      ],
    };
    const ev4 = {
      id: 1004, type: '13', timeMs: 1700000000000,
      json: JSON.stringify({
        msg: '分享歌单',
        playlist: { name: '夜跑歌单', creator: { nickname: '创建者' } },
      }),
      pics: [{ squareUrl: 'https://example.invalid/pl-square.jpg', originUrl: 'https://example.invalid/pl.jpg' }],
    };
    let calls = 0;
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/event')) {
        calls++;
        if (calls === 1) {
          return json({ code: 200, events: [ev1, ev2], more: true, lasttime: 111 });
        }
        if (calls === 2) {
          return json({
            code: 200,
            events: [ev2, ev3, ev4],
            more: false,
            lasttime: 222,
          });
        }
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.events', { uid: 42, limit: 2, offset: 2 });
    assert.strictEqual(calls, 2, 'offset=2 should fetch cursor pages rather than pass offset as lasttime');
    assert.deepStrictEqual(list.map((e) => e.id), ['1003', '1004']);
    assert.ok(h.urls.every((u) => u.includes('/weapi/user/event')));
    assert.ok(h.urls.every((u) => !u.includes('/weapi/event/get/')));

    assert.strictEqual(list[0].id, '1003');
    assert.strictEqual(list[0].type, '18');
    assert.strictEqual(list[0].timeMs, 1766404359860);
    assert.ok(list[0].text.includes('リテラチュア'));
    assert.ok(list[0].text.includes('上田麗奈'));
    assert.ok(list[0].text.includes('歌手B'));
    assert.ok(list[0].text.includes('听歌随想'));
    assert.deepStrictEqual(list[0].imageUrls, [
      'https://example.invalid/song.jpg',
      'https://example.invalid/raw.jpg',
    ]);

    assert.strictEqual(list[1].id, '1004');
    assert.strictEqual(list[1].type, '13');
    assert.strictEqual(list[1].timeMs, 1700000000000);
    assert.ok(list[1].text.includes('夜跑歌单'));
    assert.ok(list[1].text.includes('创建者'));
    assert.ok(list[1].text.includes('分享歌单'));
    assert.deepStrictEqual(list[1].imageUrls, ['https://example.invalid/pl.jpg']);
    ok('user.events cursor pagination, dedupe, share text composition and image mapping work');
  }

  // user.events 缺失字段给空值，不伪造
  {
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/event')) {
        return json({
          code: 200,
          more: false,
          events: [
            { id: 2001, type: 57, json: 'not-json', pics: null },
            { type: 35, json: JSON.stringify({ msg: '只有正文' }) },
            { id: 2002, type: 18, json: JSON.stringify({ song: {} }) },
            { id: 2003, type: 13, json: JSON.stringify({ playlist: {} }) },
          ],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.events', { uid: 42 });
    assert.deepStrictEqual(list[0], {
      id: '2001', type: '57', text: '', timeMs: 0, imageUrls: [],
    });
    assert.deepStrictEqual(list[1], {
      id: '', type: '35', text: '只有正文', timeMs: 0, imageUrls: [],
    });
    assert.deepStrictEqual(list[2], {
      id: '2002', type: '18', text: '', timeMs: 0, imageUrls: [],
    });
    assert.deepStrictEqual(list[3], {
      id: '2003', type: '13', text: '', timeMs: 0, imageUrls: [],
    });
    ok('user.events fills missing fields with empty values without fabricating content');
  }

  // user.events 404 回退 event/get/{uid}，以及成功空列表
  {
    const handler = async (opts) => {
      if (opts.url.includes('/weapi/user/event')) {
        return json({ code: 404, msg: '接口未找到！' });
      }
      if (opts.url.includes('/weapi/event/get/42')) {
        return json({
          code: 200, more: false, lasttime: 1234,
          events: [{
            id: 3001, type: 18, eventTime: 1234,
            json: JSON.stringify({ song: { name: '森林的朋克', artists: [{ name: '漓凪' }] } }),
            pics: [],
          }],
        });
      }
      throw new Error('unexpected request: ' + opts.url);
    };
    const h = makePlugin(handler);
    const list = await h.plugin.dispatch('user.events', { uid: 42, limit: 30, offset: 0 });
    assert.strictEqual(list.length, 1);
    assert.ok(list[0].text.includes('森林的朋克'));
    assert.ok(list[0].text.includes('漓凪'));
    assert.ok(h.logs.some((m) => m.includes('fallback event/get/42')));
    assert.ok(h.urls.some((u) => u.includes('/weapi/event/get/42')));

    const empty = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/event')) {
        return json({ code: 200, events: [], more: false, lasttime: -1 });
      }
      throw new Error('unexpected request: ' + opts.url);
    });
    assert.deepStrictEqual(await empty.plugin.dispatch('user.events', { uid: 42 }), []);
    ok('user.events falls back to event/get and returns [] only for successful empty list');
  }

  // user.events 错误码与格式异常
  {
    const failed = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/event')) return json({ code: 500, msg: '服务异常' });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => failed.plugin.dispatch('user.events', { uid: 42 }),
      (e) => String(e.message).includes('服务异常'),
    );

    const malformed = makePlugin(async (opts) => {
      if (opts.url.includes('/weapi/user/event')) return json({ code: 200 });
      throw new Error('unexpected request: ' + opts.url);
    });
    await assert.rejects(
      () => malformed.plugin.dispatch('user.events', { uid: 42 }),
      /用户动态响应格式异常/,
    );
    ok('user.events throws on API error and malformed payload');
  }

  console.log(`ALL PASS (${passed} groups), version=${headerVersion}`);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});