/**
 * @id netease
 * @name 网易云音乐
 * @version 2026.12.25.1
 * @description 网易云音乐在线源
 * @author ciaotanjiajun
 * @capabilities search,track,stream,lyric,playlist,playlist.sections,playlist.liked,playlist.created,playlist.collected,recommend,recommend.daily,fm,podcast,auth,comment,artist,album,chart,user,user.follows,user.followers,user.events,user.subscribedArtists,user.subscribedAlbums,wiki,mv
 * @updateUrl https://github.com/ciaotanjiajun/Music-Plugin-Netease/releases/latest/download/netease.js
 */

// 插件版本号单一来源：头部的 @version 与 handshake 返回值都从 PLUGIN_VERSION 取。
// 口径与主程序一致：YYYY.MM.DD 发 GitHub Release；YYYY.MM.DD.N（日期后加 .N，表示当天第 N 版）发 Pre-release（prerelease=true）。
const PLUGIN_VERSION = '2026.12.25.1';

// ---------------------------------------------------------------------------
// 基础工具：UTF-8 / Base64 / MD5 / AES-CBC / RSA（纯 JS，无任何宿主扩展依赖）
// ---------------------------------------------------------------------------

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | ((b2 || 0) >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function md5hex(str) {
  const msg = utf8Bytes(str);
  const len = msg.length;
  const total = (((len + 8) >> 6) + 1) << 6;
  const buf = new Array(total).fill(0);
  for (let i = 0; i < len; i++) buf[i] = msg[i];
  buf[len] = 0x80;
  const bitLen = len * 8;
  buf[total - 8] = bitLen & 0xff;
  buf[total - 7] = (bitLen >>> 8) & 0xff;
  buf[total - 6] = (bitLen >>> 16) & 0xff;
  buf[total - 5] = (bitLen >>> 24) & 0xff;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = [];
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  const add = (a, b) => (a + b) >>> 0;
  const rol = (x, c) => ((x << c) | (x >>> (32 - c))) >>> 0;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < total; off += 64) {
    const M = [];
    for (let j = 0; j < 16; j++) {
      M[j] = (buf[off + j * 4] | (buf[off + j * 4 + 1] << 8) |
        (buf[off + j * 4 + 2] << 16) | (buf[off + j * 4 + 3] << 24)) >>> 0;
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = add(add(add(F, A), K[i]), M[g]);
      A = D; D = C; C = B; B = add(B, rol(F, S[i]));
    }
    a0 = add(a0, A); b0 = add(b0, B); c0 = add(c0, C); d0 = add(d0, D);
  }
  const hx = (n) => {
    let s = '';
    for (let i = 0; i < 4; i++) {
      s += ((n >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return s;
  };
  return hx(a0) + hx(b0) + hx(c0) + hx(d0);
}

// ---- AES-128-CBC-PKCS7 ----
function gfMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p;
}
function gfPow(a, e) {
  let r = 1;
  while (e > 0) {
    if (e & 1) r = gfMul(r, a);
    a = gfMul(a, a);
    e >>= 1;
  }
  return r;
}
function rotl8(x, s) { return ((x << s) | (x >> (8 - s))) & 0xff; }
const AES_SBOX = (() => {
  const s = new Array(256);
  for (let i = 0; i < 256; i++) {
    const inv = i === 0 ? 0 : gfPow(i, 254);
    s[i] = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
  }
  return s;
})();

function aesExpandKey(key) {
  const w = [];
  for (let i = 0; i < 4; i++) w.push([key[i * 4], key[i * 4 + 1], key[i * 4 + 2], key[i * 4 + 3]]);
  const RCON = [0x01];
  for (let i = 1; i < 10; i++) RCON[i] = gfMul(RCON[i - 1], 2);
  for (let i = 4; i < 44; i++) {
    let temp = w[i - 1].slice();
    if (i % 4 === 0) {
      temp = [AES_SBOX[temp[1]] ^ RCON[i / 4 - 1], AES_SBOX[temp[2]], AES_SBOX[temp[3]], AES_SBOX[temp[0]]];
    }
    const prev = w[i - 4];
    w.push([prev[0] ^ temp[0], prev[1] ^ temp[1], prev[2] ^ temp[2], prev[3] ^ temp[3]]);
  }
  return w;
}
function aesEncryptBlock(block, w) {
  const s = block.slice();
  const addKey = (round) => {
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) s[r + 4 * c] ^= w[round * 4 + c][r];
    }
  };
  const subShift = () => {
    const t = s.slice();
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        s[r + 4 * c] = AES_SBOX[t[r + 4 * ((c + r) % 4)]];
      }
    }
  };
  const mixColumns = () => {
    for (let c = 0; c < 4; c++) {
      const i = 4 * c;
      const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i] = gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3;
      s[i + 1] = a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3;
      s[i + 2] = a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3);
      s[i + 3] = gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2);
    }
  };
  addKey(0);
  for (let round = 1; round <= 10; round++) {
    subShift();
    if (round !== 10) mixColumns();
    addKey(round);
  }
  return s;
}
function aesCbcEncrypt(plainStr, keyStr, ivStr) {
  const data = utf8Bytes(plainStr);
  const pad = 16 - (data.length % 16 || 16);
  const padded = data.slice();
  for (let i = 0; i < pad; i++) padded.push(pad);
  // PKCS7：整块时补一整块 16 字节
  if (data.length % 16 === 0) {
    for (let i = 0; i < 16; i++) padded.push(16);
  }
  const key = utf8Bytes(keyStr);
  const iv = utf8Bytes(ivStr);
  const w = aesExpandKey(key);
  let prev = iv.slice();
  const out = [];
  for (let off = 0; off < padded.length; off += 16) {
    const block = [];
    for (let i = 0; i < 16; i++) block[i] = padded[off + i] ^ prev[i];
    prev = aesEncryptBlock(block, w);
    for (let i = 0; i < 16; i++) out.push(prev[i]);
  }
  return b64encode(out);
}

// ---- 网易云 weapi 加密 ----
const W_NONCE = '0CoJUm6Qyw8W8jud';
const W_IV = '0102030405060708';
const W_PUBLIC_KEY = '010001';
const W_MODULUS = '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725'
  + '152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312e'
  + 'cbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d8'
  + '13cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7';
const W_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
function randomKey16() {
  let s = '';
  for (let i = 0; i < 16; i++) s += W_CHARS[Math.floor(Math.random() * W_CHARS.length)];
  return s;
}
function rsaEncrypt(secret) {
  const bytes = utf8Bytes(secret).reverse();
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  const m = BigInt('0x' + hex);
  const e = BigInt('0x' + W_PUBLIC_KEY);
  const n = BigInt('0x' + W_MODULUS);
  let result = 1n;
  let base = m % n;
  let exp = e;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % n;
    base = (base * base) % n;
    exp >>= 1n;
  }
  return result.toString(16).padStart(256, '0');
}
function weapiEncrypt(payload) {
  const text = JSON.stringify(payload || {});
  const secret = randomKey16();
  const params = aesCbcEncrypt(aesCbcEncrypt(text, W_NONCE, W_IV), secret, W_IV);
  const encSecKey = rsaEncrypt(secret);
  return { params, encSecKey };
}

// ---- 网易云 eapi 加密：AES-128-ECB + 大写十六进制 ----
const E_API_KEY = 'e82ckenh8dichen8';
const E_API_SEPARATOR = '-36cd479b6b5-';
function aesEcbEncryptHex(plainStr, keyStr) {
  const data = utf8Bytes(plainStr);
  // PKCS7：始终补 1..16 字节，整块时补完整 16 字节。
  const pad = 16 - (data.length % 16);
  const padded = data.slice();
  for (let i = 0; i < pad; i++) padded.push(pad);
  const key = utf8Bytes(keyStr);
  const w = aesExpandKey(key);
  let hex = '';
  for (let off = 0; off < padded.length; off += 16) {
    const block = padded.slice(off, off + 16);
    const enc = aesEncryptBlock(block, w);
    for (let i = 0; i < 16; i++) hex += enc[i].toString(16).padStart(2, '0');
  }
  return hex.toUpperCase();
}
function eapiEncrypt(urlPath, payload) {
  // 参考客户端 EApiEncrypt：路径中的 eapi 先替换成 api 再参与摘要和明文拼接。
  const requestPath = String(urlPath || '').replace('eapi', 'api');
  const data = JSON.stringify(payload || {});
  const digest = md5hex('nobody' + requestPath + 'use' + data + 'md5forencrypt');
  const text = requestPath + E_API_SEPARATOR + data + E_API_SEPARATOR + digest;
  return aesEcbEncryptHex(text, E_API_KEY);
}

// ---------------------------------------------------------------------------
// 宿主接口：musicHost.request / state / saveState / log
// ---------------------------------------------------------------------------

class NcmError extends Error {
  constructor(code, message, payload) {
    super(message);
    this.name = 'NcmError';
    this.code = code;
    this.payload = payload;
  }
}

function hostLog(msg) {
  try { musicHost.log('[ncm] ' + msg); } catch (_) {}
}

async function httpRequest(opts) {
  try {
    return await musicHost.request(opts);
  } catch (e) {
    throw new Error('网络请求失败：' + (e && e.message ? e.message : e));
  }
}

// ---------------------------------------------------------------------------
// DTO：把网易云字段翻译成协议 v1 领域模型
// ---------------------------------------------------------------------------

function asMap(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function asList(v) { return Array.isArray(v) ? v : []; }
function toInt(v, d) {
  if (typeof v === 'number' && isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && v !== '' && isFinite(Number(v))) return Math.trunc(Number(v));
  return d === undefined ? 0 : d;
}
function toStr(v, d) {
  if (v === null || v === undefined) return d === undefined ? '' : d;
  const s = String(v).trim();
  return s === '' ? (d === undefined ? '' : d) : s;
}

function dtoSongWiki(raw) {
  const data = asMap(asMap(raw).data);
  const blocks = asList(data.blocks);
  const basic = blocks.find((b) => toStr(asMap(b).code) === 'SONG_PLAY_ABOUT_SONG_BASIC');
  const creatives = asList(asMap(basic).creatives);
  const sections = [];
  const pushValues = (out, seen, list, key) => {
    for (const e of asList(list)) {
      const t = toStr(asMap(e)[key]);
      if (t && seen.indexOf(t) < 0) { seen.push(t); out.push(t); }
    }
  };
  for (const c of creatives) {
    const cm = asMap(c);
    const ui = asMap(cm.uiElement);
    const title = toStr(asMap(ui.mainTitle).title);
    if (!title) continue;
    const values = [];
    const seen = [];
    for (const r of asList(cm.resources)) {
      const t = toStr(asMap(asMap(asMap(r).uiElement).mainTitle).title);
      if (t && seen.indexOf(t) < 0) { seen.push(t); values.push(t); }
    }
    pushValues(values, seen, ui.textLinks, 'text');
    pushValues(values, seen, ui.labels, 'text');
    pushValues(values, seen, ui.subTitles, 'title');
    pushValues(values, seen, ui.descriptions, 'text');
    pushValues(values, seen, ui.descriptions, 'description');
    if (values.length) sections.push({ title, values });
  }
  // 乐谱 / 乐评等可能没有可展示值，保留标题让客户端决定是否显示占位。
  return { title: '音乐百科', sections };
}

function dtoTrack(raw, fallbackCover) {
  const m = asMap(raw);
  fallbackCover = fallbackCover || '';
  const arRaw = m.ar !== undefined ? m.ar : m.artists;
  const artists = [];
  if (Array.isArray(arRaw)) {
    for (const a of arRaw) {
      if (a && typeof a === 'object') {
        const name = toStr(a.name);
        if (name) artists.push({ id: toInt(a.id), name });
      } else {
        const name = toStr(a);
        if (name) artists.push({ id: 0, name });
      }
    }
  }
  const al = asMap(m.al !== undefined ? m.al : m.album);
  const cover = toStr(al.picUrl, toStr(m.coverUrl, toStr(m.picUrl, fallbackCover)));
  // 标签（宿主只认机器 key，中文与配色在客户端映射）：
  //   original 原曲 / vip 会员 / sq 无损 / hires 高解析 / exclusive 独家
  const priv = asMap(m.privilege);
  const fee = toInt(m.fee, toInt(priv.fee, 0));
  const tags = [];
  const origin = toInt(m.originCoverType, toInt(priv.originCoverType, 0));
  if (origin === 1) tags.push('original');
  if (origin === 2) tags.push('cover');
  if (fee === 1) tags.push('vip');
  else if (fee === 4) tags.push('paid');
  if (m.sq && typeof m.sq === 'object') tags.push('sq');
  if (m.hr && typeof m.hr === 'object') tags.push('hires');
  return {
    id: toInt(m.id),
    name: toStr(m.name),
    artists,
    albumId: toInt(al.id, toInt(m.albumId)),
    albumName: toStr(al.name, toStr(m.album)),
    coverUrl: cover,
    durationMs: toInt(m.dt, toInt(m.duration, toInt(m.durationMs))),
    mvId: toInt(m.mv, toInt(m.mvid, 0)),
    tags,
  };
}
function dtoTracks(raw, fallbackCover) {
  const out = [];
  for (const e of asList(raw)) {
    if (e && typeof e === 'object') out.push(dtoTrack(e, fallbackCover));
  }
  return out;
}
function parseRecentSongs(raw, limit) {
  const root = asMap(raw);
  const data = asMap(root.data);
  const list = asList(data.list !== undefined ? data.list : root.list);
  const max = toInt(limit, 30) > 0 ? toInt(limit, 30) : 30;
  const seen = {};
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const m = asMap(entry);
    let songRaw = m;
    if (m.data && typeof m.data === 'object' && !Array.isArray(m.data)) {
      songRaw = m.data;
    } else if (m.songInfo && typeof m.songInfo === 'object' && !Array.isArray(m.songInfo)) {
      songRaw = m.songInfo;
    }
    const song = asMap(songRaw);
    const id = toInt(song.id);
    if (id <= 0) continue;
    const key = String(id);
    if (seen[key]) continue;
    seen[key] = true;
    out.push(dtoTrack(song));
    if (out.length >= max) break;
  }
  return out;
}
function dtoPlaylist(raw, kind) {
  const m = asMap(raw);
  const creator = asMap(m.creator);
  const out = {
    id: toInt(m.id),
    name: toStr(m.name),
    coverUrl: toStr(m.coverUrl, toStr(m.coverImgUrl, toStr(m.picUrl))),
    trackCount: toInt(m.trackCount),
    creatorName: toStr(m.creatorName, toStr(creator.nickname)),
    subscribed: m.subscribed === true,
  };
  if (kind) out.kind = kind;
  return out;
}
function dtoPlaylists(raw) {
  const out = [];
  for (const e of asList(raw)) {
    if (e && typeof e === 'object') out.push(dtoPlaylist(e));
  }
  return out;
}
function dtoArtist(raw) {
  const m = asMap(raw);
  return {
    id: toInt(m.id, toInt(m.artistId)),
    name: toStr(m.name),
    avatarUrl: toStr(m.avatarUrl, toStr(m.img1v1Url, toStr(m.picUrl, toStr(m.coverUrl)))),
    briefDesc: toStr(m.briefDesc, toStr(m.description)),
    albumCount: toInt(m.albumCount, toInt(m.albumSize)),
    mvCount: toInt(m.mvCount, toInt(m.mvSize)),
  };
}
function dtoAlbum(raw) {
  const m = asMap(raw);
  const artistMap = asMap(m.artist);
  let artistName = toStr(m.artistName, toStr(artistMap.name));
  if (!artistName && Array.isArray(m.artists) && m.artists.length) {
    artistName = toStr(asMap(m.artists[0]).name);
  }
  return {
    id: toInt(m.id, toInt(m.albumId)),
    name: toStr(m.name),
    coverUrl: toStr(m.coverUrl, toStr(m.picUrl, toStr(m.coverImgUrl))),
    artistName,
    publishTimeMs: toInt(m.publishTimeMs, toInt(m.publishTime)),
  };
}
function dtoUserInfo(raw, recentSongs) {
  const m = asMap(raw);
  const profile = m.profile && typeof m.profile === 'object' ? asMap(m.profile) : m;
  // 最近播放由调用方单独请求后传入；未传入时只兼容真实的 raw.recentSongs，不再用 listenedSongs 冒充。
  const recent = recentSongs !== undefined
    ? (Array.isArray(recentSongs) ? recentSongs : [])
    : (Array.isArray(m.recentSongs) ? dtoTracks(m.recentSongs) : []);
  const hasListenSongs = (profile.listenSongs !== undefined && profile.listenSongs !== null
    && profile.listenSongs !== '')
    || (m.listenSongs !== undefined && m.listenSongs !== null && m.listenSongs !== '');
  return {
    userId: toInt(profile.userId),
    nickname: toStr(profile.nickname),
    avatarUrl: toStr(profile.avatarUrl),
    signature: toStr(profile.signature),
    follows: toInt(profile.follows),
    followeds: toInt(profile.followeds),
    eventCount: toInt(profile.eventCount),
    // user/detail 本身不含听歌量；未知时返回 null，避免把缺失字段伪装成真实的 0。
    listenSongs: hasListenSongs ? toInt(profile.listenSongs, toInt(m.listenSongs)) : null,
    birthdayMs: toInt(profile.birthdayMs, toInt(profile.birthday)),
    province: toInt(profile.province),
    city: toInt(profile.city),
    recentSongs: recent,
  };
}
function dtoUserLevel(raw) {
  const root = asMap(raw);
  const d = root.data && typeof root.data === 'object' ? asMap(root.data) : root;
  const progress = typeof d.progress === 'number' ? d.progress : 0;
  return {
    level: toInt(d.level),
    progress,
    // user/level 实测用 nowPlayCount 返回真实听歌量；若接口直接返回 listenSongs 则优先使用。
    listenSongs: toInt(d.listenSongs, toInt(d.nowPlayCount)),
    nextPlayCount: toInt(d.nextPlayCount),
  };
}
function requireSuccessCode(json, label) {
  const m = asMap(json);
  const code = toInt(m.code, -1);
  if (code !== 200) {
    throw new NcmError(code,
      toStr(m.msg, toStr(m.message, label + ' 请求失败(code=' + code + ')')), m);
  }
  return m;
}
function parseEventJson(raw) {
  let v = raw;
  for (let i = 0; i < 2 && typeof v === 'string'; i++) {
    const text = v.trim();
    if (!text) return {};
    try {
      v = JSON.parse(text);
    } catch (_) {
      return {};
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function joinEventNames(list) {
  const names = [];
  for (const e of asList(list)) {
    const name = typeof e === 'string' ? toStr(e) : toStr(asMap(e).name);
    if (name) names.push(name);
  }
  return names.join(' / ');
}
function dtoEvent(raw) {
  const m = asMap(raw);
  const j = parseEventJson(m.json);
  const msg = toStr(j.msg, toStr(j.message, toStr(m.msg, toStr(m.text, toStr(m.content)))));
  const title = toStr(j.title);

  const song = asMap(j.song !== undefined ? j.song : (j.songInfo !== undefined ? j.songInfo : asMap(j.resource).song));
  const playlist = asMap(j.playlist !== undefined
    ? j.playlist
    : (j.playList !== undefined ? j.playList : j.playlistInfo));
  let shareLine = '';
  if (Object.keys(song).length) {
    const songName = toStr(song.name, toStr(song.title, title));
    const artistName = toStr(song.artistName,
      toStr(asMap(song.artist).name,
        joinEventNames(song.artists !== undefined ? song.artists : song.ar)));
    const bits = [];
    if (songName) bits.push(songName);
    if (artistName) bits.push(artistName);
    if (bits.length) shareLine = '分享歌曲：' + bits.join(' - ');
  } else if (Object.keys(playlist).length) {
    const playlistName = toStr(playlist.name, toStr(playlist.title, title));
    const creator = asMap(playlist.creator);
    const creatorName = toStr(playlist.creatorName,
      toStr(creator.nickname, toStr(creator.name, toStr(playlist.nickname))));
    const bits = [];
    if (playlistName) bits.push(playlistName);
    if (creatorName) bits.push(creatorName);
    if (bits.length) shareLine = '分享歌单：' + bits.join(' - ');
  }

  const imageUrls = [];
  const rawImages = m.imageUrls !== undefined ? m.imageUrls : m.pics;
  for (const e of asList(rawImages)) {
    let url = '';
    if (typeof e === 'string') {
      url = toStr(e);
    } else if (e && typeof e === 'object') {
      const em = asMap(e);
      url = toStr(em.originUrl,
        toStr(em.url, toStr(em.imageUrl, toStr(em.squareUrl))));
    }
    if (url) imageUrls.push(url);
  }

  const textParts = [];
  if (shareLine) textParts.push(shareLine);
  if (msg) textParts.push(msg);
  return {
    id: toStr(m.id, toStr(m.eventId)),
    type: toStr(m.type),
    text: textParts.join('\n'),
    timeMs: toInt(m.eventTime, toInt(m.timeMs, toInt(m.timestamp, toInt(m.time)))),
    imageUrls,
  };
}
function dtoComment(raw) {
  const m = asMap(raw);
  const user = asMap(m.user);
  return {
    commentId: toStr(m.commentId),
    userId: toInt(user.userId),
    nickname: toStr(user.nickname, '匿名用户'),
    avatarUrl: toStr(user.avatarUrl),
    content: toStr(m.content),
    ipLocation: toStr(m.ipLocation),
    likedCount: toInt(m.likedCount),
    timeMs: toInt(m.timeMs, toInt(m.time)),
  };
}
function dtoAccount(profile) {
  if (!profile || !profile.userId) {
    return { loggedIn: false, userId: 0, nickname: '', avatarUrl: '', vip: false };
  }
  return {
    loggedIn: true,
    userId: toInt(profile.userId),
    nickname: toStr(profile.nickname),
    avatarUrl: toStr(profile.avatarUrl),
    vip: toInt(profile.vipType) > 0,
  };
}
function dtoPodcastEpisodeFromRecommend(item) {
  const m = asMap(item);
  const program = asMap(m.program);
  const radio = asMap(program.radio !== undefined ? program.radio : m.radio);
  const mainSong = asMap(program.mainSong);
  const showId = toInt(radio.id, 0);
  const showName = toStr(radio.name);
  const cover = toStr(program.coverUrl,
    toStr(m.picUrl, toStr(mainSong.picUrl, toStr(mainSong.coverUrl))));
  const id = toInt(mainSong.id,
    toInt(program.mainSongId, toInt(program.id)));
  return {
    showId,
    showName,
    song: {
      id,
      name: toStr(program.name, toStr(m.name)),
      artists: [{ id: showId, name: showName || '播客' }],
      albumId: showId,
      albumName: showName,
      coverUrl: cover,
      durationMs: toInt(program.duration, toInt(m.duration)),
    },
  };
}
function dtoPodcastEpisode(item, showId, showName) {
  const p = asMap(item);
  const mainSong = asMap(p.mainSong);
  const cover = toStr(p.coverUrl, toStr(mainSong.picUrl, toStr(mainSong.coverUrl)));
  const id = toInt(mainSong.id, toInt(p.mainSongId, toInt(p.id)));
  return {
    showId,
    showName,
    song: {
      id,
      name: toStr(p.name),
      artists: [{ id: showId, name: showName || '播客' }],
      albumId: showId,
      albumName: showName,
      coverUrl: cover,
      durationMs: toInt(p.duration),
    },
  };
}
function dtoPodcastShow(raw) {
  const m = asMap(raw);
  return {
    id: toInt(m.id),
    name: toStr(m.name),
    coverUrl: toStr(m.coverUrl, toStr(m.picUrl, toStr(m.coverImgUrl))),
    description: toStr(m.description, toStr(m.desc, toStr(m.rcmdText))),
  };
}

function dtoRecentVoice(item) {
  const m = asMap(item);
  let p = m;
  for (const k of ['program', 'voice', 'resource', 'song']) {
    const v = asMap(m[k]);
    if (Object.keys(v).length) { p = v; break; }
  }
  if (p === m) {
    // /api/play-record/voice/list 的真实条目把节目数据包在 data.pubDJProgramData 中。
    const data = asMap(m.data);
    const pub = asMap(data.pubDJProgramData);
    if (Object.keys(pub).length) p = pub;
    else if (Object.keys(data).length) p = data;
  }
  const main = asMap(p.mainSong);
  const simple = asMap(p.simpleSong);
  const al = asMap(simple.al !== undefined ? simple.al : simple.album);
  const radioRaw = p.radio !== undefined ? p.radio : (p.dj !== undefined ? p.dj : m.radio);
  const radio = asMap(radioRaw);
  const id = toInt(main.id, toInt(p.mainSongId,
    toInt(p.id, toInt(simple.id))));
  const name = toStr(p.name, toStr(m.name, toStr(main.name, toStr(simple.name))));
  const cover = toStr(p.coverUrl, toStr(p.picUrl, toStr(p.coverImgUrl,
    toStr(al.picUrl, toStr(main.picUrl, toStr(main.coverUrl))))));
  const duration = toInt(p.duration, toInt(p.durationMs,
    toInt(main.duration, toInt(simple.dt))));
  let showId = toInt(radio.id, toInt(p.radioId, toInt(m.radioId)));
  if (!showId) showId = toInt(asMap(p.artist).id, toInt(p.artistId));
  let showName = toStr(radio.name, toStr(p.radioName, toStr(m.showName,
    toStr(asMap(m.radio).name, toStr(p.artistName, toStr(asMap(p.artist).name))))));
  if (!showName && typeof p.artist === 'string') showName = p.artist.trim();
  if (!showName && Array.isArray(p.artists) && p.artists.length) {
    showName = toStr(asMap(p.artists[0]).name);
  }
  if (!id || !name) return null;
  const label = showName || '听书';
  return {
    showId,
    showName: showName,
    song: {
      id,
      name,
      artists: [{ id: showId, name: label }],
      albumId: showId,
      albumName: showName,
      coverUrl: cover,
      durationMs: duration,
    },
  };
}
function recentVoiceItems(json) {
  const root = asMap(json);
  const data = asMap(root.data);
  if (Array.isArray(data.list)) return data.list;
  if (Array.isArray(root.list)) return root.list;
  if (Array.isArray(data.items)) return data.items;
  const inner = asMap(data.data);
  if (Array.isArray(inner.list)) return inner.list;
  return null;
}

// ---------------------------------------------------------------------------
// 网易云客户端（cookie / weapi / 登录 / 内容）
// ---------------------------------------------------------------------------

const NCM_HOST = 'https://music.163.com';
const NCM_INTERFACE_HOST = 'https://interface.music.163.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
// 登录与账号接口统一使用参考客户端 chaunsin/netease-cloud-music 的 PC 客户端 UA 与请求环境。
const LOGIN_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) NeteaseMusicDesktop/2.3.17.1034';
const LOGIN_RISK_MESSAGE = '网易云风控拦截，请暂停尝试并稍后再试，或改用扫码 / Cookie 登录';
const LOGIN_BLOCKED_MESSAGE = '网易云登录校验未通过，请稍后重试或改用扫码 / Cookie 登录';
const COOKIE_KEY = 'ncm_cookies';
const DEVICE_ID_KEY = 'ncm_device_id';
const COOKIE_ATTRS = new Set([
  'max-age', 'expires', 'path', 'domain', 'secure', 'httponly',
  'samesite', 'priority', 'version',
]);

let cookies = {};

function loadCookies() {
  cookies = {};
  const state = musicHost.state && typeof musicHost.state === 'object' ? musicHost.state : {};
  let raw = state[COOKIE_KEY];
  if (typeof raw === 'string' && raw) {
    try { raw = JSON.parse(raw); } catch (_) { raw = null; }
  }
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(raw)) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]) !== '') {
        cookies[k] = String(raw[k]);
      }
    }
  }
}
function saveCookies() {
  const state = musicHost.state && typeof musicHost.state === 'object'
    ? Object.assign({}, musicHost.state) : {};
  state[COOKIE_KEY] = JSON.stringify(cookies);
  musicHost.state = state;
  musicHost.saveState(state);
}
function clearCookies() {
  cookies = {};
  const state = musicHost.state && typeof musicHost.state === 'object'
    ? Object.assign({}, musicHost.state) : {};
  delete state[COOKIE_KEY];
  musicHost.state = state;
  musicHost.saveState(state);
}
function generateDeviceId() {
  const chars = '0123456789ABCDEF';
  let out = '';
  for (let i = 0; i < 52; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}
function ensureDeviceId() {
  const state = musicHost.state && typeof musicHost.state === 'object'
    ? Object.assign({}, musicHost.state) : {};
  let did = toStr(cookies['deviceId'], toStr(state[DEVICE_ID_KEY]));
  if (!did) did = generateDeviceId();
  let changed = false;
  if (cookies['deviceId'] !== did) {
    cookies['deviceId'] = did;
    changed = true;
  }
  if (state[DEVICE_ID_KEY] !== did) {
    state[DEVICE_ID_KEY] = did;
    changed = true;
  }
  const cookieJson = JSON.stringify(cookies);
  if (state[COOKIE_KEY] !== cookieJson) {
    state[COOKIE_KEY] = cookieJson;
    changed = true;
  }
  if (changed) {
    musicHost.state = state;
    musicHost.saveState(state);
  }
  return did;
}
function generateChainId(deviceId) {
  return 'v1_' + deviceId + '_web_login_' + Date.now();
}
function csrfToken() { return cookies['__csrf'] || ''; }
function hasLoginCookie() { return Object.prototype.hasOwnProperty.call(cookies, 'MUSIC_U'); }
function cookieHeader() {
  return Object.keys(cookies).map((k) => k + '=' + cookies[k]).join('; ');
}
function loginCookieHeader() {
  const base = cookieHeader();
  if (/(?:^|;\s*)__remember_me=/.test(base)) return base;
  return base ? '__remember_me=true; ' + base : '__remember_me=true';
}
function loginRequestHeaders() {
  return {
    'User-Agent': LOGIN_UA,
    'Accept': '*/*',
    'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
    'Referer': NCM_HOST,
    'Content-Type': 'application/x-www-form-urlencoded',
    'Cookie': loginCookieHeader(),
  };
}
function apiCookieHeader() {
  // 内容接口与取流接口走网页请求环境，不能携带登录专用的 __remember_me。
  const base = Object.keys(cookies)
    .filter((k) => k !== '__remember_me')
    .map((k) => k + '=' + cookies[k])
    .join('; ');
  const extras = [];
  if (!Object.prototype.hasOwnProperty.call(cookies, 'os')) extras.push('os=pc');
  if (!Object.prototype.hasOwnProperty.call(cookies, 'appver')) {
    extras.push('appver=1.5.0.75771');
  }
  if (!extras.length) return base;
  return (base ? base + '; ' : '') + extras.join('; ');
}
function apiRequestHeaders() {
  return {
    'User-Agent': UA,
    'Referer': NCM_HOST + '/',
    'Origin': NCM_HOST,
    'Content-Type': 'application/x-www-form-urlencoded',
    'Cookie': apiCookieHeader(),
  };
}
function isLoginApiPath(urlPath) {
  return /^\/weapi\/login(\/|$)/.test(urlPath)
    || /^\/eapi\/w\/login(\/|$)/.test(urlPath)
    || urlPath === '/weapi/sms/captcha/sent'
    || urlPath === '/weapi/logout'
    || urlPath === '/weapi/nuser/account/get';
}
function mergeCookieString(raw) {
  if (!raw || typeof raw !== 'string') return;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name || !value || value === 'deleted') continue;
    if (COOKIE_ATTRS.has(name.toLowerCase())) continue;
    cookies[name] = value;
  }
  saveCookies();
}
function captureCookies(setCookie) {
  if (!setCookie) return;
  const rawHeaders = Array.isArray(setCookie) ? setCookie : [setCookie];
  let changed = false;
  for (const rawHeader of rawHeaders) {
    const parts = String(rawHeader).split(/,(?=\s*[A-Za-z_][A-Za-z0-9_]*=)/);
    for (const part of parts) {
      const first = part.trim().split(';')[0].trim();
      const eq = first.indexOf('=');
      if (eq <= 0) continue;
      const name = first.slice(0, eq);
      const value = first.slice(eq + 1);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !value || value === 'deleted') continue;
      if (cookies[name] !== value) {
        cookies[name] = value;
        changed = true;
      }
    }
  }
  if (changed) saveCookies();
}
function loginWithCookie(raw) {
  const text = (raw || '').trim();
  if (!text) return;
  // 只有整串 Cookie「含多个键值对，或以 MUSIC_U= 开头」才按键值对解析；
  // 直接粘贴的 MUSIC_U 值即使末尾带 = 补位，也按单字段值保存。
  const isPairList = text.indexOf(';') >= 0 || /^MUSIC_U\s*=/i.test(text);
  if (!isPairList) {
    cookies['MUSIC_U'] = text;
  } else {
    mergeCookieString(text);
  }
  saveCookies();
}

function isLoginRiskBlocked(code, rawMsg) {
  const n = Number(code);
  if (n === 8821 || n === 8822) return true;
  return /(当前登录存在安全风险|安全风险|本次操作已拦截|操作.*拦截|行为验证|风控拦截|风控)/.test(String(rawMsg || ''));
}
function isLoginVersionBlocked(code, rawMsg) {
  if (isLoginRiskBlocked(code, rawMsg)) return false;
  return /(要求更新版本|请更新版本|需要更新版本|更新版本|版本.*(过旧|过低|太低|不兼容|受限|升级)|升级.*(版本|客户端)|请升级)/.test(String(rawMsg || ''));
}
function mapApiErrorMessage(code, rawMsg) {
  const raw = String(rawMsg || '');
  if (isLoginRiskBlocked(code, raw)) return LOGIN_RISK_MESSAGE;
  if (isLoginVersionBlocked(code, raw)) return LOGIN_BLOCKED_MESSAGE;
  return raw || ('接口请求失败(code=' + code + ')');
}
function parseApiJson(resp) {
  try {
    return JSON.parse(resp.body);
  } catch (e) {
    throw new NcmError(-1, '响应不是合法 JSON | HTTP ' + toInt(resp.status));
  }
}
function logAndBuildApiError(urlPath, json) {
  const code = toInt(json.code, -1);
  const rawMsg = String(json.msg || json.message || '');
  // 原始路径、错误码和文案始终写入日志，便于确认具体风控码；不打印 Cookie。
  hostLog(urlPath + ' code=' + code + ' msg=' + (rawMsg || '-'));
  if (isLoginRiskBlocked(code, rawMsg)) {
    hostLog(urlPath + ' riskBlocked code=' + code + ' msg=' + (rawMsg || '-'));
  } else if (isLoginVersionBlocked(code, rawMsg)) {
    hostLog(urlPath + ' loginBlocked code=' + code + ' rawMsg=' + (rawMsg || '-'));
  }
  return new NcmError(code, mapApiErrorMessage(code, rawMsg), json);
}

async function weapiAtHost(host, urlPath, payload) {
  ensureDeviceId();
  const encrypted = weapiEncrypt(payload || {});
  const csrf = csrfToken();
  const url = host + urlPath + (csrf ? '?csrf_token=' + encodeURIComponent(csrf) : '');
  const resp = await httpRequest({
    url,
    method: 'POST',
    headers: isLoginApiPath(urlPath) ? loginRequestHeaders() : apiRequestHeaders(),
    body: 'params=' + encodeURIComponent(encrypted.params)
      + '&encSecKey=' + encodeURIComponent(encrypted.encSecKey),
  });
  const json = parseApiJson(resp);
  const code = toInt(json.code, -1);
  const allowed = urlPath === '/weapi/login/qrcode/client/login'
    ? [200, 800, 801, 802, 803]
    : [200];
  if (allowed.indexOf(code) < 0) {
    // 登录失败时保持现有 Cookie 状态不变，避免清理或覆盖已有登录态。
    throw logAndBuildApiError(urlPath, json);
  }
  const respHeaders = asMap(resp.headers);
  captureCookies(respHeaders['set-cookie']);
  if (json.cookie && typeof json.cookie === 'string' && json.cookie) {
    mergeCookieString(json.cookie);
  }
  hostLog(urlPath + ' code=' + code + ' msg=' + (json.msg || json.message || '-'));
  return json;
}

async function weapiAt(urlPath, payload) {
  return weapiAtHost(NCM_HOST, urlPath, payload);
}

async function eapiAt(urlPath, payload) {
  ensureDeviceId();
  const params = eapiEncrypt(urlPath, payload || {});
  const url = NCM_INTERFACE_HOST + urlPath;
  const resp = await httpRequest({
    url,
    method: 'POST',
    headers: isLoginApiPath(urlPath) ? loginRequestHeaders() : apiRequestHeaders(),
    body: 'params=' + encodeURIComponent(params),
  });
  const json = parseApiJson(resp);
  const code = toInt(json.code, -1);
  if (code !== 200) {
    // 登录失败时保持现有 Cookie 状态不变，避免清理或覆盖已有登录态。
    throw logAndBuildApiError(urlPath, json);
  }
  const respHeaders = asMap(resp.headers);
  captureCookies(respHeaders['set-cookie']);
  if (json.cookie && typeof json.cookie === 'string' && json.cookie) {
    mergeCookieString(json.cookie);
  }
  const token = toStr(json.token) || toStr(asMap(json.data).token);
  if (token && !hasLoginCookie()) {
    cookies['MUSIC_U'] = token;
    saveCookies();
  }
  hostLog(urlPath + ' code=' + code + ' msg=' + (json.msg || json.message || '-'));
  return json;
}


async function weapi(path, payload) {
  return weapiAt('/weapi/' + path, payload);
}

// 社交列表接口在不同版本网易云后端存在路径迁移：保留主路径并在 404 / 400 /
// 宿主路由未命中时回退到实测可用路径，成功一次后记住当前会话应走的路径。
let followersUseAlternate = false;
let eventsUseFallback = false;
function endpointMismatch(e) {
  if (e instanceof NcmError) {
    const code = Number(e.code);
    return code === 404 || code === 400;
  }
  return true;
}
function normalizeSocialError(e) {
  if (e instanceof NcmError && Number(e.code) === 301
    && !/登录/.test(String(e.message || ''))) {
    return new NcmError(301, '登录状态已失效，请重新登录网易云账号', e.payload);
  }
  return e;
}
function extractEventPage(json, limit) {
  const root = asMap(json);
  const data = asMap(root.data);
  const raw = root.events !== undefined ? root.events : data.events;
  if (!Array.isArray(raw)) throw new NcmError(-1, '用户动态响应格式异常');
  const rawMore = root.more !== undefined ? root.more : data.more;
  let more = false;
  if (rawMore !== undefined) {
    more = rawMore === true || rawMore === 'true' || rawMore === 1;
  } else {
    more = raw.length >= (toInt(limit, 30) > 0 ? toInt(limit, 30) : 30);
  }
  const nextLasttime = root.lasttime !== undefined ? root.lasttime : data.lasttime;
  return { events: raw, more, nextLasttime };
}
async function fetchFollowersPage(uid, cursor) {
  const getPayload = {
    userId: uid, time: '0', limit: '30', offset: '0', getcounts: 'true',
  };
  if (cursor !== '') getPayload.lasttime = cursor;
  const altPayload = { uid: String(uid), limit: '30', offset: '0' };
  if (cursor !== '') altPayload.lasttime = cursor;
  const callGet = async () => {
    const json = await weapi('user/getfolloweds/' + uid, getPayload);
    requireSuccessCode(json, 'user/getfolloweds');
    if (!Array.isArray(json.followeds)) throw new NcmError(-1, '粉丝列表响应格式异常');
    return json;
  };
  const callAlt = async () => {
    const json = await weapi('user/followeds/' + uid, altPayload);
    requireSuccessCode(json, 'user/followeds');
    if (!Array.isArray(json.followeds)) throw new NcmError(-1, '粉丝列表响应格式异常');
    return json;
  };
  if (!followersUseAlternate) {
    try {
      return await callGet();
    } catch (e) {
      if (!endpointMismatch(e)) throw e;
      let json;
      try {
        json = await callAlt();
      } catch (e2) {
        throw (e2 instanceof NcmError ? e2 : e);
      }
      followersUseAlternate = true;
      return json;
    }
  }
  try {
    return await callAlt();
  } catch (e) {
    if (!endpointMismatch(e)) throw e;
    let json;
    try {
      json = await callGet();
    } catch (e2) {
      throw (e2 instanceof NcmError ? e2 : e);
    }
    followersUseAlternate = false;
    return json;
  }
}
async function fetchEventsPage(uid, limit, lasttime) {
  const callPrimary = async () => {
    // 协议要求：/user/event 传 uid、limit、lasttime，offset 不能直接当 lasttime。
    const json = await weapi('user/event', {
      uid: String(uid), limit: String(limit), lasttime: String(lasttime),
    });
    requireSuccessCode(json, 'user/event');
    return json;
  };
  const callFallback = async () => {
    const json = await weapi('event/get/' + uid, {
      getcounts: true, time: lasttime, limit: String(limit), total: false,
    });
    requireSuccessCode(json, 'event/get');
    return json;
  };
  if (!eventsUseFallback) {
    try {
      return await callPrimary();
    } catch (e) {
      if (!endpointMismatch(e)) throw e;
      // 2026-12-24 实测 /weapi/user/event 返回 404，可用接口为 /weapi/event/get/{uid}。
      hostLog('user/event 404, fallback event/get/' + uid);
      let json;
      try {
        json = await callFallback();
      } catch (e2) {
        throw (e2 instanceof NcmError ? e2 : e);
      }
      eventsUseFallback = true;
      return json;
    }
  }
  try {
    return await callFallback();
  } catch (e) {
    if (!endpointMismatch(e)) throw e;
    let json;
    try {
      json = await callPrimary();
    } catch (e2) {
      throw (e2 instanceof NcmError ? e2 : e);
    }
    eventsUseFallback = false;
    return json;
  }
}

function normalizeIdList(raw) {
  const out = [];
  const seen = {};
  for (const entry of asList(raw)) {
    const id = entry && typeof entry === 'object'
      ? toInt(entry.id !== undefined ? entry.id : entry.songId, -1)
      : toInt(entry, -1);
    if (id <= 0 || seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}
function isTruthyFlag(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}
function isExplicitFalseFlag(v) {
  return v === false || v === 0 || v === '0' || v === 'false';
}
function pickLikedPlaylist(list, uid) {
  const ranked = [];
  for (const item of asList(list)) {
    if (!item || typeof item !== 'object') continue;
    const name = toStr(item.name);
    if (!/喜欢的音乐/.test(name)) continue;
    // 用户收藏的同名歌单 subscribed=true，不能当作自己的「喜欢的音乐」。
    if (isTruthyFlag(item.subscribed)) continue;
    const ownerRaw = item.userId !== undefined
      ? item.userId
      : (item.creatorId !== undefined ? item.creatorId : asMap(item.creator).userId);
    const ownerId = toInt(ownerRaw, 0);
    if (uid > 0 && ownerId > 0 && ownerId !== uid) continue;
    let score = 0;
    if (isExplicitFalseFlag(item.subscribed)) score += 100;
    if (toInt(item.specialType, 0) === 5) score += 50;
    if (ownerId > 0 && ownerId === uid) score += 20;
    if (/喜欢的音乐$/.test(name)) score += 5;
    ranked.push({ item, score, index: ranked.length });
  }
  if (!ranked.length) return null;
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked[0].item;
}
function playlistKindForUser(raw, uid, likedId) {
  const m = asMap(raw);
  const id = toInt(m.id, 0);
  if ((likedId > 0 && id === likedId) || toInt(m.specialType, 0) === 5) {
    return 'liked';
  }
  if (isTruthyFlag(m.subscribed)) return 'collected';
  const ownerRaw = m.userId !== undefined
    ? m.userId
    : (m.creatorId !== undefined ? m.creatorId : asMap(m.creator).userId);
  const ownerId = toInt(ownerRaw, 0);
  if (uid > 0 && ownerId > 0 && ownerId !== uid) return 'collected';
  return 'created';
}
function extractPlaylistTrackIds(detail) {
  const p = asMap(detail);
  const hasTrackIds = Array.isArray(p.trackIds);
  const hasTracks = Array.isArray(p.tracks);
  if (!hasTrackIds && !hasTracks) return null;
  if (hasTrackIds) {
    const ids = normalizeIdList(p.trackIds);
    if (ids.length) return ids;
  }
  if (hasTracks) {
    const ids = normalizeIdList(p.tracks);
    if (ids.length) return ids;
  }
  return [];
}

function streamItemMeta(raw, fallbackLevel) {
  const m = asMap(raw);
  const free = m.freeTrialInfo;
  return {
    code: toInt(m.code, -1),
    fee: toInt(m.fee, 0),
    freeTrialInfo: free === undefined || free === null ? null : free,
    level: m.level !== undefined && m.level !== null ? toStr(m.level) : toStr(fallbackLevel),
    msg: toStr(m.msg || m.message || ''),
  };
}
function hasStreamRestriction(meta) {
  const m = asMap(meta);
  const code = toInt(m.code, -1);
  const fee = toInt(m.fee, 0);
  const msg = toStr(m.msg);
  return isLoginRiskBlocked(code, msg)
    || code === 301 || code === 404 || code === -200 || code === -110
    || fee > 0
    || /VIP|会员|付费|购买|无版权|下架/i.test(msg);
}
function classifyStreamError(meta, networkFailed) {
  const m = asMap(meta);
  const code = toInt(m.code, -1);
  const fee = toInt(m.fee, 0);
  const free = m.freeTrialInfo === undefined ? null : m.freeTrialInfo;
  const level = toStr(m.level);
  const msg = toStr(m.msg);
  let reason = 'no_url';
  let message = '暂无可用播放地址';
  if (networkFailed) {
    reason = 'network_error';
    message = '网络请求失败，请稍后重试';
  } else if (isLoginRiskBlocked(code, msg)) {
    reason = 'risk_blocked';
    message = LOGIN_RISK_MESSAGE;
  } else if (code === 301) {
    reason = 'login_expired';
    message = '网易云登录状态已失效，请重新登录';
  } else if (code === 404 || code === -200) {
    reason = 'copyright_unavailable';
    message = '歌曲无版权或已下架';
  } else if (code === -110 || fee === 1 || fee === 4 || fee === 8 || /VIP|会员|付费|购买/i.test(msg)) {
    reason = 'vip_required';
    message = '需要网易云会员或付费购买';
  } else if (msg) {
    message = msg;
  }
  return {
    code,
    fee,
    freeTrialInfo: free,
    level,
    msg,
    reason,
    message,
  };
}
function formatStreamFreeTrial(value) {
  if (value === null || value === undefined) return 'null';
  try { return JSON.stringify(value); } catch (_) { return String(value); }
}
function logStreamItem(stage, id, meta, hasUrl) {
  const m = asMap(meta);
  hostLog('stream.resolve ' + stage + ' id=' + id
    + ' code=' + toInt(m.code, -1)
    + ' fee=' + toInt(m.fee, 0)
    + ' freeTrialInfo=' + formatStreamFreeTrial(m.freeTrialInfo)
    + ' level=' + (toStr(m.level) || '-')
    + ' msg=' + (toStr(m.msg) || '-')
    + ' hasUrl=' + (hasUrl ? 'true' : 'false'));
}
function buildStreamError(id, meta, networkFailed) {
  const c = classifyStreamError(meta, networkFailed);
  return {
    id: toInt(id, -1),
    code: c.code,
    fee: c.fee,
    freeTrialInfo: c.freeTrialInfo,
    level: c.level,
    msg: c.msg,
    reason: c.reason,
    message: c.message,
  };
}

const ncm = {
  async qrKey() {
    const json = await weapi('login/qrcode/unikey', { type: 1 });
    const key = toStr(json.unikey);
    if (!key) throw new NcmError(-1, '获取二维码失败');
    return key;
  },
  qrUrl(key) {
    const did = ensureDeviceId();
    return NCM_HOST + '/login?codekey=' + key + '&chainId=' + generateChainId(did);
  },
  qrCheck(key) {
    return weapi('login/qrcode/client/login', { key, type: 1 });
  },
  phoneLogin(phone, password) {
    return eapiAt('/eapi/w/login/cellphone', {
      phone,
      countrycode: 86,
      remember: 'true',
      type: '1',
      https: 'true',
      password: md5hex(password || ''),
    });
  },
  smsCaptchaSent(phone) {
    return weapiAtHost(NCM_INTERFACE_HOST, '/weapi/sms/captcha/sent', {
      cellphone: phone,
      ctcode: 86,
      secrete: 'music_middleuser_pclogin',
    });
  },
  phoneLoginCaptcha(phone, captcha) {
    return eapiAt('/eapi/w/login/cellphone', {
      phone,
      countrycode: 86,
      remember: 'true',
      type: '1',
      https: 'true',
      captcha,
    });
  },
  async account() {
    const json = await weapi('nuser/account/get');
    if (json.profile && typeof json.profile === 'object') return json.profile;
    if (json.account && typeof json.account === 'object') {
      const a = json.account;
      return {
        userId: a.userId !== undefined ? a.userId : a.id,
        nickname: a.nickname || a.userName || '',
        avatarUrl: a.avatarUrl || '',
      };
    }
    return null;
  },
  async logout() {
    try { await weapi('logout'); } catch (_) {}
    clearCookies();
  },
  async userPlaylists(uid, limit, offset) {
    const uidNum = toInt(uid, 0);
    if (uidNum <= 0) throw new NcmError('bad_request', '用户 ID 无效，无法获取用户歌单');
    const lim = toInt(limit, 100) > 0 ? toInt(limit, 100) : 100;
    const off = toInt(offset, 0) >= 0 ? toInt(offset, 0) : 0;
    const json = await weapi('user/playlist', {
      uid: String(uidNum), limit: String(lim), offset: String(off), includeVideo: 'true',
    });
    if (!Array.isArray(json.playlist)) throw new NcmError(-1, '歌单列表响应格式异常');
    return json.playlist;
  },
  async playlistDetail(id) {
    const json = await weapi('v6/playlist/detail', { id: String(id), n: '100000', s: '8' });
    if (!json.playlist || typeof json.playlist !== 'object') {
      throw new NcmError(-1, '获取歌单详情失败');
    }
    return json.playlist;
  },
  async dailySongs() {
    const json = await weapi('v3/discovery/recommend/songs');
    const data = asMap(json.data);
    if (Array.isArray(data.dailySongs)) return data.dailySongs;
    return asList(json.recommend);
  },
  async personalFm() {
    const json = await weapi('v1/radio/get');
    return asList(json.data);
  },
  async recommendPlaylists() {
    const json = await weapi('v1/discovery/recommend/resource');
    return asList(json.recommend);
  },
  async hotPlaylists(limit, offset) {
    const json = await weapi('playlist/list', {
      cat: '全部', order: 'hot', limit: String(limit), offset: String(offset), total: 'true',
    });
    return asList(json.playlists);
  },
  async songUrls(ids, br) {
    const levels = {
      64000: 'standard',
      128000: 'standard',
      192000: 'higher',
      320000: 'exhigh',
      999000: 'lossless',
    };
    const brNum = toInt(br, 320000) || 320000;
    const level = levels[brNum] || 'exhigh';
    const requested = [];
    const requestedSet = {};
    for (const rawId of asList(ids)) {
      const id = toInt(rawId, -1);
      if (id < 0 || requestedSet[id]) continue;
      requestedSet[id] = true;
      requested.push(id);
    }
    const urls = {};
    const errors = {};
    const metaById = {};
    if (!requested.length) return { urls, errors };

    let v1Failed = null;
    try {
      const json = await weapi('song/enhance/player/url/v1', {
        ids: JSON.stringify(requested), level: level, encodeType: 'mp3',
      });
      hostLog('stream.resolve v1 ids=' + requested.join(',')
        + ' code=' + toInt(json.code, 200) + ' msg=' + (toStr(json.msg || json.message) || '-'));
      for (const item of asList(json.data)) {
        if (!item || typeof item !== 'object') continue;
        const id = toInt(item.id, -1);
        if (id < 0 || !requestedSet[id]) continue;
        const meta = streamItemMeta(item, level);
        const url = typeof item.url === 'string' ? item.url.trim() : '';
        metaById[String(id)] = meta;
        logStreamItem('v1', id, meta, !!url);
        if (url) urls[String(id)] = url;
      }
    } catch (e) {
      v1Failed = e;
      const code = e instanceof NcmError ? e.code : -1;
      const msg = String(e && e.message ? e.message : e);
      hostLog('stream.resolve v1 failed ids=' + requested.join(',') + ' code=' + code + ' msg=' + msg);
      const meta = {
        code,
        fee: 0,
        freeTrialInfo: null,
        level,
        msg,
      };
      for (const id of requested) {
        metaById[String(id)] = meta;
        logStreamItem('v1-error', id, meta, false);
      }
    }

    let fallbackFailed = null;
    if (!v1Failed) {
      const missingIds = requested.filter((id) => !urls[String(id)]);
      if (missingIds.length) {
        hostLog('stream.resolve fallback song/enhance/player/url ids=' + missingIds.join(','));
        try {
          const fb = await weapi('song/enhance/player/url', {
            ids: JSON.stringify(missingIds), br: brNum,
          });
          hostLog('stream.resolve fallback ids=' + missingIds.join(',')
            + ' code=' + toInt(fb.code, 200) + ' msg=' + (toStr(fb.msg || fb.message) || '-'));
          for (const item of asList(fb.data)) {
            if (!item || typeof item !== 'object') continue;
            const id = toInt(item.id, -1);
            if (id < 0 || !requestedSet[id]) continue;
            const fbMeta = streamItemMeta(item, level);
            const url = typeof item.url === 'string' ? item.url.trim() : '';
            logStreamItem('fallback', id, fbMeta, !!url);
            const prev = metaById[String(id)];
            if (url) {
              urls[String(id)] = url;
              metaById[String(id)] = fbMeta;
            } else if (!prev) {
              metaById[String(id)] = fbMeta;
            } else if (hasStreamRestriction(fbMeta)) {
              metaById[String(id)] = fbMeta;
            } else if (!hasStreamRestriction(prev) && (fbMeta.code !== -1 || fbMeta.msg)) {
              metaById[String(id)] = fbMeta;
            }
          }
        } catch (e) {
          fallbackFailed = e;
          const code = e instanceof NcmError ? e.code : -1;
          const msg = String(e && e.message ? e.message : e);
          hostLog('stream.resolve fallback failed ids=' + missingIds.join(',') + ' code=' + code + ' msg=' + msg);
        }
      }
    }

    for (const id of requested) {
      if (urls[String(id)]) continue;
      const meta = metaById[String(id)] || {
        code: -1, fee: 0, freeTrialInfo: null, level: level, msg: '',
      };
      let networkFailed = false;
      if (v1Failed) {
        networkFailed = !(v1Failed instanceof NcmError);
      } else if (fallbackFailed && !hasStreamRestriction(meta)) {
        networkFailed = true;
      }
      errors[String(id)] = buildStreamError(id, meta, networkFailed);
      hostLog('stream.resolve error id=' + id
        + ' reason=' + errors[String(id)].reason
        + ' code=' + errors[String(id)].code
        + ' msg=' + (errors[String(id)].msg || '-'));
    }
    return { urls, errors };
  },
  async songComments(id, limit, offset) {
    return weapi('v1/resource/comments/R_SO_4_' + id, {
      rid: String(id), type: '0', limit: String(limit), offset: String(offset), beforeTime: '0',
    });
  },
  async addSongComment(id, content) {
    if (!hasLoginCookie()) {
      throw new NcmError(301, '请先登录网易云账号后再发布评论');
    }
    const text = String(content == null ? '' : content).trim();
    if (!text) throw new NcmError(-1, '评论内容不能为空');
    if (text.length > 140) throw new NcmError(-1, '评论最多 140 个字');
    const json = await weapi('resource/comments/add', {
      threadId: 'R_SO_4_' + id,
      content: text,
      csrf_token: csrfToken(),
    });
    const raw = (json.comment && typeof json.comment === 'object')
      ? json.comment
      : (json.data && typeof json.data === 'object' && json.data.comment
        ? json.data.comment : null);
    return raw ? dtoComment(raw) : null;
  },
  async deleteSongComment(id, commentId) {
    if (!hasLoginCookie()) {
      throw new NcmError(301, '请先登录网易云账号后再撤回评论');
    }
    const cid = toStr(commentId).trim();
    if (!cid) throw new NcmError(-1, '缺少评论 ID，无法撤回');
    await weapi('resource/comments/delete', {
      threadId: 'R_SO_4_' + id,
      commentId: cid,
      csrf_token: csrfToken(),
    });
    return true;
  },
  async lyric(id, withRomaji = true) {
    // 网易云带 rv=-1 会额外生成 romalrc，首包明显变慢（实测日语歌约 150ms → 600ms）。
    // 主程序首屏先不带 rv 快速拉原文+译文，用户切到「音」时再带 withRomaji 补拉罗马音。
    // 带 yv=-1 时会同时返回逐字歌词 yrc、逐字译文 ytlrc、逐字罗马音 yromalrc（实测不增加首包时延，3 次中位 60~80ms）。
    const payload = { id: String(id), lv: '-1', kv: '-1', tv: '-1', yv: '-1' };
    if (withRomaji) payload.rv = '-1';
    const json = await weapi('song/lyric', payload);
    const pick = (key) => {
      const node = json[key];
      return node && typeof node === 'object' ? String(node.lyric || '') : '';
    };
    return {
      lrc: pick('lrc'),
      tlyric: pick('tlyric'),
      romalrc: withRomaji ? pick('romalrc') : '',
      yrc: pick('yrc'),
      ytlrc: pick('ytlrc'),
      yromalrc: pick('yromalrc'),
    };
  },
  async search(keyword, type, limit, offset) {
    const payload = {
      s: keyword, type: String(type), limit: String(limit), offset: String(offset), total: 'true',
    };
    try {
      const json = await weapi('search/get', payload);
      if (toInt(json.code, -1) === 200) return json;
    } catch (_) {}
    return weapi('cloudsearch/pc/search', payload);
  },
  async userDetail(uid) { return weapi('user/detail/' + uid); },
  async recentSongs(limit) {
    const n = toInt(limit, 30) > 0 ? toInt(limit, 30) : 30;
    const payload = { limit: String(n) };
    try {
      return await weapiAt('/api/v1/record/recent/song', payload);
    } catch (e) {
      // 2026-12-24 实测 /api/v1/record/recent/song 已返回 404，新版接口迁移到 play-record/song/list。
      if (e instanceof NcmError && Number(e.code) === 404) {
        hostLog('recentSongs 404, fallback /api/play-record/song/list');
        return await weapiAt('/api/play-record/song/list', payload);
      }
      throw e;
    }
  },
  async songWiki(id) { return weapi('song/play/about/block/page', { songId: id }); },
  async userLevel() {
    const json = await weapi('user/level');
    const root = asMap(json);
    const d = root.data && typeof root.data === 'object' ? asMap(root.data) : root;
    if (d.level === undefined || d.level === null || d.level === ''
      || !isFinite(Number(d.level))) {
      throw new NcmError(-1, '用户等级响应缺少等级数据');
    }
    return json;
  },
  async userFollows(uid, limit, offset) {
    const json = await weapi('user/getfollows/' + uid, {
      limit: String(limit), offset: String(offset),
    });
    requireSuccessCode(json, 'user/getfollows');
    if (!Array.isArray(json.follow)) throw new NcmError(-1, '关注列表响应格式异常');
    return json.follow;
  },
  async userFollowers(uid, limit, offset) {
    if (!hasLoginCookie()) {
      throw new NcmError(301, '当前未登录网易云账号，无法查看粉丝列表');
    }
    const lim = toInt(limit, 30) > 0 ? toInt(limit, 30) : 30;
    const off = Math.max(0, toInt(offset, 0));
    const out = [];
    const seen = {};
    let skipped = 0;
    let cursor = '';
    let lastTime = '';
    for (let pageNo = 0; pageNo < 200 && out.length < lim; pageNo++) {
      let json;
      try {
        json = await fetchFollowersPage(uid, cursor);
      } catch (e) {
        throw normalizeSocialError(e);
      }
      const raw = json.followeds;
      if (!raw.length) break;
      let nextCursor = '';
      for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const m = asMap(item);
        const timeVal = toStr(m.time);
        if (timeVal) {
          nextCursor = timeVal;
          lastTime = timeVal;
        }
        const id = toInt(m.userId);
        const key = id > 0 ? String(id) : '';
        if (key) {
          if (seen[key]) continue;
          seen[key] = true;
        }
        if (skipped < off) {
          skipped++;
          continue;
        }
        out.push(item);
        if (out.length >= lim) break;
      }
      if (out.length >= lim) break;
      const hasMore = json.more === true || json.more === 'true'
        || json.more === 1 || json.more === '1';
      if (!hasMore) break;
      const cursorNext = nextCursor || lastTime || toStr(json.lasttime);
      if (!cursorNext || cursorNext === String(cursor)) break;
      cursor = cursorNext;
    }
    return out;
  },
  async userEvents(uid, limit, offset) {
    const lim = toInt(limit, 30) > 0 ? toInt(limit, 30) : 30;
    const off = Math.max(0, toInt(offset, 0));
    const out = [];
    const seen = {};
    let skipped = 0;
    let cursor = -1;
    for (let pageNo = 0; pageNo < 200 && out.length < lim; pageNo++) {
      const json = await fetchEventsPage(uid, lim, cursor);
      const pageData = extractEventPage(json, lim);
      const raw = pageData.events;
      if (!raw.length) break;
      let progressed = false;
      for (const item of raw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        const m = asMap(item);
        const id = toStr(m.id, toStr(m.eventId));
        if (id) {
          if (seen[id]) continue;
          seen[id] = true;
        }
        progressed = true;
        if (skipped < off) {
          skipped++;
          continue;
        }
        out.push(item);
        if (out.length >= lim) break;
      }
      if (out.length >= lim) break;
      if (!pageData.more) break;
      const nextCursor = toInt(pageData.nextLasttime, -999999);
      if (nextCursor === -999999 || nextCursor === cursor) break;
      if (!progressed) break;
      cursor = nextCursor;
    }
    return out;
  },
  async artistSublist(limit, offset) {
    if (!hasLoginCookie()) {
      throw new NcmError(301, '当前未登录网易云账号，无法查看收藏的歌手');
    }
    const json = await weapi('artist/sublist', {
      limit: String(limit), offset: String(offset),
    });
    if (!Array.isArray(json.data)) throw new NcmError(-1, '收藏的歌手响应格式异常');
    return json.data;
  },
  async albumSublist(limit, offset) {
    if (!hasLoginCookie()) {
      throw new NcmError(301, '当前未登录网易云账号，无法查看收藏的专辑');
    }
    const json = await weapi('album/sublist', {
      limit: String(limit), offset: String(offset),
    });
    if (!Array.isArray(json.data)) throw new NcmError(-1, '收藏的专辑响应格式异常');
    return json.data;
  },
  async likedSongIds(uid) {
    const uidNum = toInt(uid, 0);
    if (uidNum <= 0) {
      hostLog('likedSongIds invalid uid=' + String(uid));
      throw new NcmError('bad_request', '用户 ID 无效，无法获取喜欢歌曲');
    }
    try {
      const json = await weapi('song/like/get', { uid: String(uidNum) });
      const rawIds = json && Array.isArray(json.ids) ? json.ids : null;
      if (rawIds) {
        const ids = normalizeIdList(rawIds);
        if (ids.length) {
          hostLog('likedSongIds song/like/get ok uid=' + uidNum + ' count=' + ids.length);
          return ids;
        }
        hostLog('likedSongIds song/like/get empty ids uid=' + uidNum + ', fallback user/playlist');
      } else {
        hostLog('likedSongIds song/like/get missing ids uid=' + uidNum
          + ' code=' + toInt(json && json.code, -1)
          + ' msg=' + (toStr(json && (json.msg || json.message)) || '-')
          + ', fallback user/playlist');
      }
    } catch (e) {
      const code = e instanceof NcmError ? e.code : -1;
      const msg = String(e && e.message ? e.message : e);
      hostLog('likedSongIds song/like/get failed uid=' + uidNum + ' code=' + code + ' msg=' + msg
        + ', fallback user/playlist');
    }

    let list;
    try {
      list = await this.userPlaylists(uidNum);
    } catch (e) {
      const code = e instanceof NcmError ? e.code : -1;
      const msg = String(e && e.message ? e.message : e);
      hostLog('likedSongIds fallback user/playlist failed uid=' + uidNum + ' code=' + code + ' msg=' + msg);
      throw new NcmError(code, '获取喜欢歌曲失败：' + mapApiErrorMessage(code, msg), e && e.payload);
    }
    const liked = pickLikedPlaylist(list, uidNum);
    if (!liked) {
      hostLog('likedSongIds fallback liked playlist not found uid=' + uidNum
        + ' playlists=' + asList(list).length);
      throw new NcmError(-1, '获取喜欢歌曲失败：未找到「喜欢的音乐」歌单');
    }
    const likedId = toInt(liked.id, -1);
    if (likedId <= 0) {
      hostLog('likedSongIds fallback liked playlist invalid id uid=' + uidNum);
      throw new NcmError(-1, '获取喜欢歌曲失败：喜欢的音乐歌单 ID 无效');
    }
    hostLog('likedSongIds fallback liked playlist uid=' + uidNum
      + ' playlistId=' + likedId + ' name=' + toStr(liked.name));
    let detail;
    try {
      detail = await this.playlistDetail(likedId);
    } catch (e) {
      const code = e instanceof NcmError ? e.code : -1;
      const msg = String(e && e.message ? e.message : e);
      hostLog('likedSongIds fallback playlist detail failed playlistId=' + likedId
        + ' code=' + code + ' msg=' + msg);
      throw new NcmError(code, '获取喜欢歌曲失败：' + mapApiErrorMessage(code, msg), e && e.payload);
    }
    const ids = extractPlaylistTrackIds(detail);
    if (ids === null) {
      hostLog('likedSongIds fallback playlist detail malformed playlistId=' + likedId);
      throw new NcmError(-1, '获取喜欢歌曲失败：歌单详情响应格式异常');
    }
    hostLog('likedSongIds fallback playlist detail ok playlistId=' + likedId + ' count=' + ids.length);
    return ids;
  },
  async likeSong(id, like) {
    await weapi('song/like', { trackId: id, id, like: !!like });
  },
  async songsDetail(ids) {
    if (!ids.length) return [];
    const c = ids.map((id) => '{"id":' + id + '}').join(',');
    const json = await weapi('song/detail', {
      ids: '[' + ids.join(',') + ']',
      c: '[' + c + ']',
    });
    return asList(json.songs);
  },
  async playlistTracks(pid, trackIds, add) {
    if (!trackIds.length) return;
    await weapi('playlist/manipulate/tracks', {
      op: add ? 'add' : 'del', pid,
      trackIds: '[' + trackIds.join(',') + ']', ime: 'true',
    });
  },
  async playlistCreate(name) {
    const json = await weapi('playlist/create', { name, privacy: '0' });
    return toInt(json.id);
  },
  async playlistSubscribe(id, t) {
    const pid = toInt(id, 0);
    if (pid <= 0) throw new NcmError('bad_request', '歌单 ID 无效');
    if (toInt(t, 1) === 0) {
      // 2026-12-24 实测取消收藏走 playlist/unsubscribe；旧 playlist/{id}/subscribe 返回 404。
      await weapi('playlist/unsubscribe', { id: String(pid) });
    } else {
      // 2026-12-24 实测收藏歌单使用 /weapi/playlist/subscribe + t=1，随后 detail.subscribed=true。
      await weapi('playlist/subscribe', { id: String(pid), t: 1 });
    }
  },
  async weapiFirstOk(paths, payload) {
    let last = null;
    for (const path of paths) {
      try {
        return await weapi(path, payload);
      } catch (e) {
        last = e;
        if (!(e instanceof NcmError) || (e.code !== 404 && e.code !== 400)) throw e;
      }
    }
    throw last || new NcmError(-1, '全部路径不可用');
  },
  async playlistUpdate(id, name, description) {
    if (name !== undefined && name !== null) {
      await this.weapiFirstOk([
        'playlist/update/name', 'playlist/name/update',
      ], { id: String(id), name });
    }
    if (description !== undefined && description !== null) {
      await weapi('playlist/desc/update', { id: String(id), desc: description });
    }
  },
  async playlistDelete(id) {
    await weapi('playlist/remove', { ids: '[' + id + ']' });
  },
  async artistDetail(id) { return weapi('v1/artist/' + id); },
  async artistSongs(id, offset, limit) {
    return weapi('v1/artist/songs', {
      id: String(id), private_cloud: 'true', work_type: '1',
      order: 'hot', offset: String(offset), limit: String(limit),
    });
  },
  async albumDetail(id) { return weapi('v1/album/' + id); },
  async toplists() {
    const json = await weapi('toplist');
    return asList(json.list);
  },
  async fmTrash(id) {
    await weapi('radio/trash/add', { songId: id, alg: 'RT', time: '25' });
  },
  async playlistReorder(pid, orderedIds) {
    const unique = [];
    const seen = {};
    for (const raw of asList(orderedIds)) {
      const id = toInt(raw, -1);
      if (id <= 0) throw new NcmError('bad_request', '排序歌曲 ID 无效');
      if (seen[id]) continue;
      seen[id] = true;
      unique.push(id);
    }
    if (!unique.length) throw new NcmError('bad_request', '排序歌曲列表不能为空');
    const detail = await this.playlistDetail(pid);
    if (toInt(detail.specialType, 0) === 5) {
      throw new NcmError(-1, '「喜欢的音乐」歌单不支持调整歌曲顺序');
    }
    if (detail.subscribed === true) {
      throw new NcmError(-1, '收藏的歌单不支持调整歌曲顺序');
    }
    const current = extractPlaylistTrackIds(detail);
    if (current === null) throw new NcmError(-1, '歌单详情响应格式异常');
    if (!current.length) throw new NcmError(-1, '歌单暂无可排序歌曲');
    const sortedCurrent = current.slice().sort((a, b) => a - b);
    const sortedUnique = unique.slice().sort((a, b) => a - b);
    let sameSet = sortedCurrent.length === sortedUnique.length;
    if (sameSet) {
      for (let i = 0; i < sortedCurrent.length; i++) {
        if (sortedCurrent[i] !== sortedUnique[i]) { sameSet = false; break; }
      }
    }
    if (!sameSet) {
      throw new NcmError(-1, '排序列表与歌单当前歌曲不一致，请刷新后重试');
    }
    let alreadyOrdered = current.length === unique.length;
    if (alreadyOrdered) {
      for (let i = 0; i < unique.length; i++) {
        if (current[i] !== unique[i]) { alreadyOrdered = false; break; }
      }
    }
    if (alreadyOrdered) return;
    hostLog('playlist.reorder start pid=' + pid + ' count=' + unique.length);
    try {
      // 2026-12-24 实测 playlist/manipulate/tracks op=update 返回 200 但服务端顺序不变；
      // 改用真实生效的 del 后按目标顺序 add，并在结束后重新拉取详情校验。
      // 实测 add 会把传入曲目按反向落到歌单里，因此这里反向提交，落盘顺序才与目标顺序一致。
      await this.playlistTracks(pid, current, false);
      await this.playlistTracks(pid, unique.slice().reverse(), true);
    } catch (e) {
      const code = e instanceof NcmError ? e.code : -1;
      const msg = String(e && e.message ? e.message : e);
      hostLog('playlist.reorder failed pid=' + pid + ' code=' + code + ' msg=' + msg);
      try {
        const partial = extractPlaylistTrackIds(await this.playlistDetail(pid));
        if (partial && partial.length) await this.playlistTracks(pid, partial, false);
        await this.playlistTracks(pid, current.slice().reverse(), true);
      } catch (re) {
        hostLog('playlist.reorder restore failed pid=' + pid + ' msg='
          + String(re && re.message ? re.message : re));
      }
      throw e instanceof NcmError ? e : new NcmError(-1, '歌单排序失败：' + msg);
    }
    const finalIds = extractPlaylistTrackIds(await this.playlistDetail(pid));
    let ok = Array.isArray(finalIds) && finalIds.length === unique.length;
    if (ok) {
      for (let i = 0; i < unique.length; i++) {
        if (finalIds[i] !== unique[i]) { ok = false; break; }
      }
    }
    if (!ok) {
      hostLog('playlist.reorder verify failed pid=' + pid + ' expected=' + unique.join(',')
        + ' got=' + (Array.isArray(finalIds) ? finalIds.join(',') : 'null'));
      try {
        if (finalIds && finalIds.length) await this.playlistTracks(pid, finalIds, false);
        await this.playlistTracks(pid, current.slice().reverse(), true);
      } catch (re) {
        hostLog('playlist.reorder restore failed pid=' + pid + ' msg='
          + String(re && re.message ? re.message : re));
      }
      throw new NcmError(-1, '歌单排序未生效');
    }
    hostLog('playlist.reorder ok pid=' + pid + ' count=' + unique.length);
  },
  async djProgramRecommend(limit) {
    const json = await weapi('personalized/djprogram', { limit: String(limit) });
    return asList(json.result);
  },
  async djPrograms(radioId, limit, offset, asc) {
    // 2026-12-24 实测 dj/program/{radioId} 返回空 programs，真实节目列表接口为 dj/program/byradio。
    const json = await weapi('dj/program/byradio', {
      radioId: String(radioId),
      limit: String(limit),
      offset: String(offset),
      asc: asc ? 'true' : 'false',
    });
    if (!Array.isArray(json.programs)) throw new NcmError(-1, '播客节目列表响应格式异常');
    return json.programs;
  },
  async djSubed(limit, offset) {
    const json = await weapi('djradio/get/subed', {
      limit: String(limit), offset: String(offset), total: 'true',
    });
    return asList(json.djRadios);
  },
  async recentVoices(limit) {
    const json = await weapiAt('/api/play-record/voice/list', {
      limit: String(limit),
    });
    return json;
  },
};

// ---------------------------------------------------------------------------
// 协议 v1 分发
// ---------------------------------------------------------------------------

function page(items, total, offset, limit) {
  const list = Array.isArray(items) ? items : [];
  const lim = toInt(limit, 0) > 0 ? toInt(limit, 0) : list.length;
  const off = Math.max(0, toInt(offset, 0));
  const sliced = lim > 0 && list.length > lim ? list.slice(0, lim) : list;
  const totalNum = toInt(total, sliced.length);
  return {
    items: sliced,
    total: totalNum,
    hasMore: totalNum > 0 ? off + sliced.length < totalNum : sliced.length >= lim && lim > 0,
  };
}

const CAPABILITIES = [
  'search', 'track', 'stream', 'lyric', 'playlist',
  'playlist.sections', 'playlist.liked', 'playlist.created', 'playlist.collected',
  'recommend', 'recommend.daily', 'fm', 'podcast', 'auth', 'comment', 'artist', 'album',
  'chart', 'user', 'user.follows', 'user.followers', 'user.events',
  'user.subscribedArtists', 'user.subscribedAlbums', 'wiki', 'mv',
];

async function dispatch(method, p) {
  p = asMap(p);
  const i = (k, d) => p[k] !== undefined && p[k] !== null ? toInt(p[k], d || 0) : (d || 0);
  const s = (k, d) => p[k] !== undefined && p[k] !== null ? String(p[k]) : (d || '');
  const b = (k, d) => typeof p[k] === 'boolean' ? p[k] : (d === undefined ? false : d);
  const ints = (k) => Array.isArray(p[k]) ? p[k].map((e) => toInt(e)) : [];

  switch (method) {
    case 'handshake':
      return {
        protocol: 1,
        plugin: { id: 'netease', name: '网易云音乐', version: PLUGIN_VERSION },
        capabilities: CAPABILITIES,
      };
    case 'shutdown':
      return { ok: true };

    // 账号
    case 'auth.state': {
      if (!hasLoginCookie()) return { hasSession: false, loggedIn: false };
      try {
        const profile = await ncm.account();
        const valid = profile && (toInt(profile.userId, 0) > 0
          || toInt(profile.id, 0) > 0 || toStr(profile.nickname));
        if (valid) return { hasSession: true, loggedIn: true };
        hostLog('auth.state expired profile=empty');
        return {
          hasSession: false,
          loggedIn: false,
          expired: true,
          needLogin: true,
          reason: 'login_expired',
          message: '登录状态已失效，请重新登录网易云账号',
        };
      } catch (e) {
        const code = e instanceof NcmError ? Number(e.code) : -1;
        const msg = String(e && e.message ? e.message : e);
        const expired = code === 301 || code === 302 || code === 800
          || /(未登录|登录已失效|登录失效|登录过期|Cookie.*失效|账号.*失效|需要登录|HTTP\s*(401|403))/i.test(msg);
        hostLog('auth.state verify ' + (expired ? 'expired' : 'failed')
          + ' code=' + code + ' msg=' + (msg || '-'));
        if (expired) {
          return {
            hasSession: false,
            loggedIn: false,
            expired: true,
            needLogin: true,
            reason: 'login_expired',
            message: '登录状态已失效，请重新登录网易云账号',
          };
        }
        // 网络异常或临时接口错误时保留已有 Cookie 登录态，提示稍后重试验证。
        return {
          hasSession: true,
          loggedIn: true,
          verified: false,
          message: '暂时无法验证登录状态，请稍后重试',
        };
      }
    }
    case 'auth.cookie.help':
      return {
        mode: 'single',
        fields: ['MUSIC_U'],
        summary: '填写 MUSIC_U 值即可 | 也可以粘贴整串 Cookie',
        steps: ['登录 music.163.com → F12 → 应用 / Application → Cookies → 复制 / Copy MUSIC_U 的值'],
        placeholder: 'MUSIC_U 值 | 整串 Cookie',
      };
    case 'auth.cookie.export': {
      if (!hasLoginCookie() || !cookieHeader()) {
        throw new NcmError(-1, '当前未登录，无法导出 Cookie');
      }
      return { cookie: cookieHeader() };
    }
    case 'auth.account':
      return dtoAccount(await ncm.account());
    case 'auth.qr.create': {
      const key = await ncm.qrKey();
      return { key, url: ncm.qrUrl(key) };
    }
    case 'auth.qr.poll': {
      const res = await ncm.qrCheck(s('key'));
      const code = toInt(res.code, -1);
      if (code === 800) return { status: 'expired' };
      if (code === 801) return { status: 'waiting' };
      if (code === 802) {
        return { status: 'scanned', message: String(res.message || res.msg || '') };
      }
      if (code === 803) {
        return { status: 'authorized', account: dtoAccount(await ncm.account()) };
      }
      return {
        status: 'failed',
        message: String(res.message || res.msg || ('二维码状态异常(' + code + ')')),
      };
    }
    case 'auth.login.cookie':
      loginWithCookie(s('raw') || s('cookie'));
      return { ok: hasLoginCookie() };
    case 'auth.login.phone':
      await ncm.phoneLogin(s('phone'), s('password'));
      return { ok: hasLoginCookie() };
    case 'auth.sms.send': {
      const smsRes = await ncm.smsCaptchaSent(s('phone'));
      if (smsRes && smsRes.data === false) {
        throw new NcmError(toInt(smsRes.code, 200),
          String(smsRes.message || smsRes.msg || '短信验证码发送失败'), smsRes);
      }
      return { ok: true };
    }
    case 'auth.login.sms':
      await ncm.phoneLoginCaptcha(s('phone'), s('captcha'));
      return { ok: hasLoginCookie() };
    case 'auth.logout':
      await ncm.logout();
      return { ok: true };

    // 曲目
    case 'search.tracks': {
      const raw = await ncm.search(s('q'), 1, i('limit', 30), i('offset'));
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      let items = dtoTracks(r.songs);
      // search/get 的歌曲项不带专辑封面，按 id 补一次详情，避免列表封面空白。
      const missing = items.filter((t) => !t.coverUrl && t.id > 0)
        .map((t) => t.id).slice(0, 50);
      if (missing.length) {
        try {
          const details = dtoTracks(await ncm.songsDetail(missing));
          const byId = {};
          for (const d of details) byId[String(d.id)] = d;
          items = items.map((t) => {
            const d = byId[String(t.id)];
            if (!d) return t;
            return Object.assign({}, t, {
              coverUrl: t.coverUrl || d.coverUrl,
              albumId: t.albumId || d.albumId,
              albumName: t.albumName || d.albumName,
              durationMs: t.durationMs || d.durationMs,
              artists: (t.artists && t.artists.length) ? t.artists : d.artists,
            });
          });
        } catch (_) {}
      }
      return page(items, toInt(r.songCount), i('offset'), i('limit', 30));
    }
    case 'track.detail':
      return dtoTracks(await ncm.songsDetail(ints('ids')));
    case 'track.wiki': {
      const raw = await ncm.songWiki(i('id'));
      return dtoSongWiki(raw);
    }
    case 'stream.resolve': {
      const resolved = await ncm.songUrls(ints('ids'), i('br', 320000));
      const urls = asMap(resolved.urls);
      const out = {};
      for (const id of Object.keys(urls)) {
        // 网易云 CDN 同时支持 https；优先 https，避免 Android 9+ 明文流量策略拦截播放。
        const url = String(urls[id]).replace(/^http:\/\//i, 'https://');
        out[id] = {
          url,
          headers: { 'User-Agent': UA, 'Referer': NCM_HOST + '/' },
        };
      }
      const errors = asMap(resolved.errors);
      if (Object.keys(errors).length) out._errors = errors;
      return out;
    }
    case 'lyric.get': {
      // 老主程序不传 withRomaji：沿用旧行为默认带罗马音；新主程序首屏传 false 提速，
      // 切「音」时传 true 按需补拉。
      const wantRomaji = p.withRomaji === undefined
        ? true
        : (p.withRomaji === true || p.withRomaji === 1 ||
          p.withRomaji === '1' || p.withRomaji === 'true');
      const r = await ncm.lyric(i('id'), wantRomaji);
      return {
        lrc: r.lrc || '',
        translated: r.tlyric || '',
        romaji: r.romalrc || '',
        // 逐字歌词（网易云 YRC）：无逐字数据时明确返回空串，宿主回退按行线性进度。
        yrc: r.yrc || '',
        ytlrc: r.ytlrc || '',
        yromalrc: r.yromalrc || '',
      };
    }
    case 'fm.trash':
      await ncm.fmTrash(i('id'));
      return { ok: true };

    // 推荐
    case 'recommend.daily':
      return dtoTracks(await ncm.dailySongs());
    case 'recommend.fm':
      return dtoTracks(await ncm.personalFm());
    case 'recommend.playlists':
      return dtoPlaylists(await ncm.recommendPlaylists());
    case 'playlist.hot':
      return dtoPlaylists(await ncm.hotPlaylists(i('limit', 30), i('offset')));

    // 歌单
    case 'playlist.user': {
      const uid = i('uid');
      const raw = await ncm.userPlaylists(uid, i('limit', 100), i('offset', 0));
      const liked = pickLikedPlaylist(raw, uid);
      const likedId = liked ? toInt(liked.id, 0) : 0;
      const items = [];
      for (const item of asList(raw)) {
        if (!item || typeof item !== 'object') continue;
        items.push(dtoPlaylist(item, playlistKindForUser(item, uid, likedId)));
      }
      return items;
    }
    case 'playlist.get': {
      const raw = await ncm.playlistDetail(i('id'));
      const rawMap = asMap(raw);
      const detailKind = toInt(rawMap.specialType, 0) === 5
        ? 'liked'
        : (isTruthyFlag(rawMap.subscribed) ? 'collected' : 'other');
      const info = dtoPlaylist(raw, detailKind);
      return {
        info,
        tracks: dtoTracks(raw.tracks, info.coverUrl || ''),
      };
    }
    case 'search.playlists': {
      const raw = await ncm.search(s('q'), 1000, i('limit', 30), i('offset'));
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      const items = dtoPlaylists(r.playlists);
      return page(items, toInt(r.playlistCount), i('offset'), i('limit', 30));
    }
    case 'search.artists': {
      const raw = await ncm.search(s('q'), 100, i('limit', 30), i('offset'));
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      const items = asList(r.artists)
        .filter((e) => e && typeof e === 'object').map((e) => dtoArtist(e));
      return page(items, toInt(r.artistCount), i('offset'), i('limit', 30));
    }
    case 'search.albums': {
      const raw = await ncm.search(s('q'), 10, i('limit', 30), i('offset'));
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      const items = asList(r.albums)
        .filter((e) => e && typeof e === 'object').map((e) => dtoAlbum(e))
        .filter((a) => a.id > 0);
      return page(items, toInt(r.albumCount), i('offset'), i('limit', 30));
    }
    case 'search.users': {
      const raw = await ncm.search(s('q'), 1002, i('limit', 30), i('offset'));
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      const items = asList(r.userprofiles)
        .filter((e) => e && typeof e === 'object').map((e) => dtoUserInfo(e));
      return page(items, toInt(r.userprofileCount), i('offset'), i('limit', 30));
    }
    case 'mv.detail': {
      const id = i('id');
      if (id <= 0) throw new NcmError('bad_request', 'MV ID 无效');
      const resp = await httpRequest({
        url: 'https://music.163.com/api/mv/detail?id=' + id + '&type=mp4',
        method: 'GET',
        headers: {
          'User-Agent': UA,
          'Referer': NCM_HOST + '/',
          'Cookie': apiCookieHeader(),
        },
      });
      captureCookies(asMap(resp.headers)['set-cookie']);
      let raw = {};
      try { raw = JSON.parse(resp.body || '{}'); } catch (_) {}
      if (toInt(resp.status, 0) !== 200 || toInt(raw.code, 0) !== 200) {
        throw new NcmError('mv_unavailable', '该歌曲暂无可用 MV');
      }
      const d = asMap(raw.data);
      const brs = asMap(d.brs);
      const urls = {};
      let best = '';
      for (const k of ['240', '480', '720', '1080']) {
        const u = toStr(brs[k]).replace(/^http:/, 'https:');
        if (u) { urls[k] = u; best = u; }
      }
      if (!best) throw new NcmError('mv_unavailable', '该歌曲暂无可用 MV');
      return {
        id: toInt(d.id, id),
        name: toStr(d.name),
        artistName: toStr(d.artistName),
        artistId: toInt(d.artistId),
        coverUrl: toStr(d.cover).replace(/^http:/, 'https:'),
        durationMs: toInt(d.duration),
        playCount: toInt(d.playCount),
        publishTime: toStr(d.publishTime),
        url: best,
        urls,
      };
    }
    case 'playlist.likedIds':
      return ncm.likedSongIds(i('uid'));
    case 'like.set':
      await ncm.likeSong(i('id'), b('like', true));
      return { ok: true };
    case 'playlist.tracks':
      await ncm.playlistTracks(i('pid'), ints('ids'), b('add', true));
      return { ok: true };
    case 'playlist.create':
      return ncm.playlistCreate(s('name'));
    case 'playlist.subscribe':
      await ncm.playlistSubscribe(i('id'), i('t'));
      return { ok: true };
    case 'playlist.update':
      await ncm.playlistUpdate(i('id'),
        p.name !== undefined ? String(p.name) : null,
        p.description !== undefined ? String(p.description) : null);
      return { ok: true };
    case 'playlist.delete':
      await ncm.playlistDelete(i('id'));
      return { ok: true };
    case 'playlist.reorder':
      await ncm.playlistReorder(i('pid'), ints('ids'));
      return { ok: true };

    // 内容发现
    case 'charts.list': {
      const list = await ncm.toplists();
      return list.filter((e) => e && typeof e === 'object').map((e) => ({
        playlist: dtoPlaylist(e),
        updateFrequency: toStr(e.updateFrequency),
      }));
    }
    case 'artist.detail': {
      const raw = await ncm.artistDetail(i('id'));
      const artistRaw = raw && raw.artist && typeof raw.artist === 'object' && !Array.isArray(raw.artist)
        ? raw.artist : null;
      if (!artistRaw || toInt(artistRaw.id, toInt(artistRaw.artistId)) <= 0) {
        throw new NcmError(-1, '歌手详情响应缺少歌手信息');
      }
      return { artist: dtoArtist(artistRaw), hotSongs: dtoTracks(raw.hotSongs) };
    }
    case 'artist.songs': {
      const raw = await ncm.artistSongs(i('id'), i('offset'), i('limit', 100));
      if (!raw || !Array.isArray(raw.songs)) throw new NcmError(-1, '歌手歌曲响应格式异常');
      const items = dtoTracks(raw.songs);
      const r = page(items, toInt(raw.total, items.length), i('offset'), i('limit', 100));
      r.hasMore = raw.more === true;
      return r;
    }
    case 'album.detail': {
      const raw = await ncm.albumDetail(i('id'));
      const albumRaw = raw && raw.album && typeof raw.album === 'object' && !Array.isArray(raw.album)
        ? raw.album : null;
      if (!albumRaw || toInt(albumRaw.id, toInt(albumRaw.albumId)) <= 0) {
        throw new NcmError(-1, '专辑详情响应缺少专辑信息');
      }
      const info = dtoAlbum(albumRaw);
      return { album: info, tracks: dtoTracks(raw.songs, info.coverUrl || '') };
    }
    case 'comments.get': {
      const raw = await ncm.songComments(i('id'), i('limit', 20), i('offset'));
      const mapComments = (list) => asList(list)
        .filter((e) => e && typeof e === 'object').map((e) => dtoComment(e));
      return {
        hot: mapComments(raw.hotComments),
        items: mapComments(raw.comments),
        total: toInt(raw.total),
      };
    }
    case 'comments.add': {
      const comment = await ncm.addSongComment(i('id'), s('content'));
      return { ok: true, comment };
    }
    case 'comments.delete': {
      await ncm.deleteSongComment(i('id'), s('commentId'));
      return { ok: true };
    }

    // 播客
    case 'podcast.recommend': {
      const list = await ncm.djProgramRecommend(i('limit', 20));
      return list.filter((e) => e && typeof e === 'object').map(dtoPodcastEpisodeFromRecommend);
    }
    case 'podcast.episodes': {
      const showId = i('showId');
      const showName = s('showName');
      const list = await ncm.djPrograms(showId, i('limit', 50), i('offset'), b('asc', true));
      return list.filter((e) => e && typeof e === 'object')
        .map((e) => dtoPodcastEpisode(e, showId, showName));
    }
    case 'search.podcastShows': {
      // 2026-12-24 实测 search/get type=1009 忽略 limit/offset：只从 offset=0 返回固定 30 条，
      // 因此这里固定拉取第一页并在本地按 offset/limit 切片。
      const lim = i('limit', 30) > 0 ? i('limit', 30) : 30;
      const off = Math.max(0, i('offset', 0));
      const raw = await ncm.search(s('q'), 1009, 30, 0);
      const r = raw.result && typeof raw.result === 'object' ? asMap(raw.result) : raw;
      const list = asList(r.djRadios !== undefined ? r.djRadios : (r.djprograms !== undefined ? r.djprograms : []));
      const all = list.filter((e) => e && typeof e === 'object').map(dtoPodcastShow);
      const items = all.slice(off, off + lim);
      return page(items, all.length, off, lim);
    }
    case 'podcast.subscribed': {
      const list = await ncm.djSubed(i('limit', 30), i('offset'));
      return list.filter((e) => e && typeof e === 'object').map(dtoPodcastShow);
    }
    case 'podcast.recentVoices': {
      const lim = i('limit', 50) > 0 ? i('limit', 50) : 50;
      const json = await ncm.recentVoices(lim);
      const rawList = recentVoiceItems(json);
      if (rawList === null) throw new NcmError(-1, '最近收听响应格式异常');
      return rawList
        .filter((e) => e && typeof e === 'object')
        .map(dtoRecentVoice)
        .filter((e) => e !== null)
        .slice(0, lim);
    }

    // 用户 / 社交
    case 'user.detail': {
      const uid = i('uid');
      const raw = await ncm.userDetail(uid);
      let detailRaw = raw;
      const hasProfile = raw && raw.profile && typeof raw.profile === 'object' && !Array.isArray(raw.profile);
      const profileObj = hasProfile ? raw.profile : null;
      const hasListen = profileObj
        ? (profileObj.listenSongs !== undefined && profileObj.listenSongs !== null && profileObj.listenSongs !== '')
        : (raw && raw.listenSongs !== undefined && raw.listenSongs !== null && raw.listenSongs !== '');
      if (!hasListen && uid > 0) {
        try {
          const lvlRaw = await ncm.userLevel();
          const lvlRoot = asMap(lvlRaw);
          const lvlData = lvlRoot.data && typeof lvlRoot.data === 'object' ? asMap(lvlRoot.data) : lvlRoot;
          const lvlUid = toInt(lvlData.userId, 0);
          if ((lvlUid === 0 || lvlUid === uid)
            && (lvlData.listenSongs !== undefined || lvlData.nowPlayCount !== undefined)) {
            const realListen = toInt(lvlData.listenSongs, toInt(lvlData.nowPlayCount));
            if (profileObj) {
              detailRaw = Object.assign({}, raw, {
                profile: Object.assign({}, profileObj, { listenSongs: realListen }),
              });
            } else if (raw && typeof raw === 'object') {
              detailRaw = Object.assign({}, raw, { listenSongs: realListen });
            }
          }
        } catch (e) {
          hostLog('user.detail userLevel failed uid=' + uid
            + ' code=' + (e && e.code !== undefined ? e.code : '-')
            + ' msg=' + (e && e.message ? e.message : e));
        }
      }
      let recentSongs = [];
      let recentFailed = false;
      let recentError = '';
      try {
        const limit = i('limit', 30);
        recentSongs = parseRecentSongs(await ncm.recentSongs(limit), limit);
      } catch (e) {
        recentFailed = true;
        recentError = String(e && e.message ? e.message : e);
        hostLog('user.detail recentSongs failed uid=' + uid
          + ' code=' + (e && e.code !== undefined ? e.code : '-')
          + ' msg=' + recentError);
      }
      const detail = dtoUserInfo(detailRaw, recentSongs);
      if (recentFailed) {
        detail.recentSongsFailed = true;
        detail.recentSongsError = recentError;
      }
      return detail;
    }
    case 'user.level':
      return dtoUserLevel(await ncm.userLevel());
    case 'user.follows': {
      const list = await ncm.userFollows(i('uid'), i('limit', 30), i('offset'));
      return list.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => dtoUserInfo(e));
    }
    case 'user.followers': {
      const list = await ncm.userFollowers(i('uid'), i('limit', 30), i('offset'));
      return list.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => dtoUserInfo(e));
    }
    case 'user.events': {
      const list = await ncm.userEvents(i('uid'), i('limit', 30), i('offset'));
      return list.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => dtoEvent(e));
    }
    case 'user.subscribedArtists': {
      const list = await ncm.artistSublist(i('limit', 30), i('offset'));
      const items = list.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => dtoArtist(e)).filter((e) => e.id > 0);
      if (list.length > 0 && items.length === 0) {
        throw new NcmError(-1, '收藏的歌手列表缺少有效 ID');
      }
      return items;
    }
    case 'user.subscribedAlbums': {
      const list = await ncm.albumSublist(i('limit', 30), i('offset'));
      const items = list.filter((e) => e && typeof e === 'object' && !Array.isArray(e))
        .map((e) => dtoAlbum(e)).filter((e) => e.id > 0);
      if (list.length > 0 && items.length === 0) {
        throw new NcmError(-1, '收藏的专辑列表缺少有效 ID');
      }
      return items;
    }
  }
  const err = new Error('method not found: ' + method);
  err.code = -32601;
  throw err;
}

loadCookies();

module.exports = { dispatch };