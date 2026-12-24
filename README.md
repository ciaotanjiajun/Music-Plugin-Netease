# 网易云插件 | Music-Plugin-Netease

**「音乐」播放器的网易云音乐在线源插件仓库**：与主程序仓库 [`ciaotanjiajun/Music`](https://github.com/ciaotanjiajun/Music) 完全分离，只维护网易云音乐「`netease`」这一个在线源，源码位于 `plugins/netease/plugin.js`。单文件 JavaScript，同一份脚本在 Windows 与 Android 宿主「QuickJS 运行时」上运行。

其他在线源不在本仓库 | 以后每加一个源就单独建一个插件仓库，互不牵连。

在线源在这里描述自己 | 有什么能力、数据从哪来、有哪些限制；主程序 README 只讲宿主与插件框架。

> [!IMPORTANT]
> ### 免责与分发来源声明
>
> 1. **零中转服务器**：本仓库只分发 JavaScript 插件脚本，**不设立、不运营、不持有任何用于存储、托管或分发音乐内容、歌词、封面或播放流的服务器**。
> 2. **数据源直连**：插件在运行时由用户自有账号**直接向对应在线源「当前为网易云音乐」请求**曲目信息、封面、歌词与音频流；登录态只保存在用户本机「宿主数据目录 `<数据根>/plugins/<id>/state.json`」。
> 3. **原包与安全**：插件不对在线源返回的任何内容做二次打包、注入或篡改。
> 4. **版权与合规**：所有音乐、封面、歌词、商标的版权均归各自权利人所有。用户需自行判断使用场景的合法性，并遵守在线源的服务条款与版权规范。本仓库与插件均与网易云音乐官方无任何隶属关系。

## 目录

- [网易云插件 | Music-Plugin-Netease](#网易云插件--music-plugin-netease)
  - [目录](#目录)
  - [特性概览](#特性概览)
  - [支持的在线源](#支持的在线源)
  - [安装](#安装)
  - [插件协议](#插件协议)
  - [发布与 CI](#发布与-ci)
  - [免责声明](#免责声明)

## 特性概览

- **登录**：扫码登录「二维码过期自动换码」/ 手机号 + 密码 | 短信验证码 / Cookie 登录；会话 Cookie 持久化，支持导出当前账号完整 Cookie 供备份与再登录。
- **在线内容**：我的歌单 | 我喜欢的音乐 | 收藏歌单、歌单详情，新建 | 编辑 | 排序 | 删除歌单；每日推荐、私人 FM、排行榜、搜索「歌曲 | 歌手 | 专辑 | 用户 | 歌单 | 播客」、关注 | 粉丝 | 用户动态、专辑与艺人详情、歌曲 MV 详情。
- **播客与听书**：推荐播客、节目列表、最近收听与订阅播客。
- **歌词**：逐字歌词、翻译、罗马音。
- **评论**：查看热门 | 最新评论；登录后可发布评论「140 字以内，使用当前登录账号」，也可撤回自己发布的评论。播客页提供推荐节目，并在「我的播客」展示当前账号订阅的播客。
- **音质**：128K | 192K | 320K | 无损；取流按用户音质设置逐级降级，v1 接口无地址时回退旧取流接口一次；无版权、会员专享、登录失效、风控或网络失败通过 `_errors` 返回真实原因，不伪造播放地址。
- **曲目标签**：`dtoTrack` 输出 `original / cover / vip / paid / sq / hires`，由宿主渲染为 `原曲`、`翻唱`、`VIP`、`付费`、`SQ`、`Hi-Res` 小圆角 badge。
- **纯 JavaScript**：脚本内置 UTF-8 | Base64 | MD5 | AES-CBC | AES-ECB | RSA 等工具，无任何宿主扩展依赖；联网统一走宿主提供的 `musicHost.request`。

## 支持的在线源

| 在线源 | 标识 | 搜索 \| 详情 | 登录 | 歌单 | 每日推荐 \| 私人 FM | 排行榜 | 播客 \| 听书 | 歌词 | 评论 | 音质 |
|---|---|---|---|---|---|---|---|---|---|---|
| **网易云音乐** | `netease` | ✅ | ✅ 扫码 \| 手机号 \| 短信 | ✅ | ✅ | ✅ | ✅ | ✅ 逐字 \| 翻译 \| 罗马音 | ✅ 查看 \| 发布 | ✅ 128K \| 192K \| 320K \| 无损 |

说明：

- 当前源码：[`plugins/netease/plugin.js`](plugins/netease/plugin.js)，`@capabilities`：`search, track, stream, lyric, playlist, recommend, recommend.daily, fm, podcast, auth, comment, artist, album, chart, user, user.follows, user.followers, user.events, user.subscribedArtists, user.subscribedAlbums, wiki, mv`。
- 插件发布类型只由 tag 与 GitHub Release 的 Pre-release 标记区分；宿主「设置 → 更新渠道」按该标记选择可接收的更新。
- 歌曲能否播放取决于账号版权 | 会员状态；逐字歌词 | 翻译 | 罗马音与音质档位取决于在线源返回的数据。

## 安装

- 应用内「设置 → 插件管理」或插件页的「官方插件」卡片一键安装 | 更新：宿主会从本仓库最新 Release 下载 `netease.js` 并比较 `@version`。
- 手动安装地址：<https://github.com/ciaotanjiajun/Music-Plugin-Netease/releases/latest/download/netease.js>
- 也可以在播放器插件页「＋」里「从地址导入」或「从文件导入」该 `.js`「Android 走 SAF」。
- 安装后落盘在宿主数据目录 `<数据根>/plugins/netease/`「`plugin.js` | `manifest.json` | `state.json`」；Windows 与 Android 完全同构。

## 插件协议

- 单文件 JavaScript，头部 JSDoc 声明 `@id` | `@name` | `@version` | `@description` | `@author` | `@capabilities` | `@updateUrl`；
- 导出 `module.exports = { dispatch(method, params) }`；
- 当前 `netease` 插件实现的方法：`handshake`、`auth.*`「`qr.create` | `qr.poll` | `cookie.help` | `cookie.export` | `login.cookie` | `login.phone` | `login.sms` | `sms.send` | `state` | `account` | `logout`」、`search.tracks` | `search.artists` | `search.albums` | `search.users` | `search.playlists` | `search.podcastShows`、`track.detail`、`stream.resolve`、`lyric.get`、`mv.detail`、`playlist.*`、`recommend.daily` | `recommend.fm` | `recommend.playlists`、`podcast.recommend` | `podcast.episodes` | `podcast.subscribed` | `podcast.recentVoices`、`charts.list`、`comments.get` | `comments.add` | `comments.delete`、`artist.detail` | `artist.songs`、`album.detail`、`user.*`、`like.set`、`fm.trash`、`shutdown` 等；
- `auth.cookie.help` 返回 Cookie 登录说明 `{mode: 'single', fields: ['MUSIC_U'], summary, steps, placeholder}`；`auth.cookie.export` 在已登录时返回 `{cookie}` 当前账号完整 Cookie 字符串，可直接传给 `auth.login.cookie`，未登录时报「当前未登录，无法导出 Cookie」；登录成功持久化 Cookie，退出登录清空，日志不打印完整 Cookie。
- 登录协议对齐 `chaunsin/netease-cloud-music`：扫码创建与轮询使用 `type=1`，二维码内容附带 `chainId=v1_<deviceId>_web_login_<毫秒时间戳>`，插件持久化稳定 `deviceId` 供扫码、短信、登录与账号请求复用；短信验证码通过 `interface.music.163.com/weapi/sms/captcha/sent` 发送并携带 `cellphone / ctcode=86 / secrete=music_middleuser_pclogin`；手机号密码与验证码登录使用 EAPI `AES-128-ECB` 加密请求 `/eapi/w/login/cellphone`。仅登录相关与账号校验请求使用 PC 客户端 UA、`Accept-Language`、`Referer` 与 `__remember_me=true` Cookie；所有内容接口与取流接口使用网页 UA、`Referer`、`Origin` 和 `apiCookieHeader()`，不携带桌面 UA 与 `__remember_me`。`8821 / 8822` 风控码及安全风险、行为验证等风控文案统一映射为「网易云风控拦截，请暂停尝试并稍后再试，或改用扫码 / Cookie 登录」，版本限制错误映射为可读提示，日志保留原始请求路径、错误码与文案，登录失败不自动重试、不重置 `deviceId`、不清空已有 Cookie。
- `auth.state` 在存在 Cookie 时会请求账号接口校验登录态；Cookie 已过期或账号失效时返回 `{hasSession: false, loggedIn: false, expired: true, needLogin: true, message: '登录状态已失效，请重新登录网易云账号'}`，网络异常时保留已有登录态并提示稍后重试。
- `stream.resolve` 仍返回可播曲目的 `{id: {url, headers}}`，没有可播 URL 时不伪造地址；逐首读取并记录 `code / fee / freeTrialInfo / level / msg`，通过 `_errors` 按曲目 id 返回 `{id, code, fee, freeTrialInfo, level, msg, reason, message}`，用于区分登录失效 `login_expired`、会员或付费 `vip_required`、无版权下架 `copyright_unavailable`、风控 `risk_blocked`、网络失败 `network_error` 与暂无地址 `no_url`；v1 接口无地址时仅回退旧 `song/enhance/player/url` 查询一次。
- `lyric.get` 入参 `{id, withRomaji}`，返回 `{lrc, translated, romaji, yrc, ytlrc, yromalrc}`：`lrc` / `translated` / `romaji` 为行级原文 / 译文 / 罗马音；`yrc` / `ytlrc` / `yromalrc` 为逐字歌词（YRC）原文 / 逐字译文 / 逐字罗马音，在线源没有逐字歌词时明确返回空字符串，由宿主回退按行线性进度。
- `user.detail` 的 `recentSongs` 由独立的最近播放请求获取，默认 30 首，兼容 `data` / `songInfo` / 歌曲对象并按 id 去重、过滤无效 id；最近播放请求失败时返回空数组并附带 `recentSongsFailed / recentSongsError`，不影响用户资料。`user.detail` 的 `listenSongs` 在本人场景用 `user/level` 的真实 `nowPlayCount` 补齐，无法确认时返回 `null` 而不伪造 0；`user.level` 响应缺少等级数据时抛明确错误。
- 歌单操作：收藏 | 取消收藏使用 `playlist/subscribe`（`t=1`）与 `playlist/unsubscribe`；排序仅支持可编辑的自建歌单，通过删除后按目标顺序重新加入并重新拉取详情校验，失败时恢复原顺序并抛错，喜欢的音乐与收藏歌单明确提示不支持。
- 播客：节目列表使用 `dj/program/byradio`，最近收听解析 `/api/play-record/voice/list` 的 `data.pubDJProgramData` 并按 `limit` 截断；播客搜索从 `offset=0` 拉取后本地按 `limit / offset` 切片，正确计算 `total / hasMore`。
- 社交方法：`user.follows` 返回关注列表，`user.followers` 返回粉丝列表，`user.events` 返回用户动态；三者入参均为 `{uid, limit, offset}`，返回对应 DTO 列表。`user.followers` 使用粉丝接口游标分页并在本地换算 `limit / offset`、去重过滤；未登录、Cookie 失效、接口错误或响应格式异常时抛出可读错误，只有接口成功且确实无数据时才返回空数组。`user.events` 将 `offset` 换算为游标翻页参数，逐条映射 `{id, type, text, timeMs, imageUrls}`，分享歌曲或歌单时把可读标题与歌手拼入 `text`，字段缺失给空值不伪造。`user.subscribedArtists` / `user.subscribedAlbums` 对未登录、接口失败、响应异常或缺少有效 ID 抛明确错误，不返回空对象冒充真实数据。
- 完整协议与宿主 API 见主程序仓库的 [`docs/PLUGIN_PROTOCOL.md`](https://github.com/ciaotanjiajun/Music/blob/main/docs/PLUGIN_PROTOCOL.md)。
- 第三方可以按同一协议自写在线源插件，通过宿主插件页导入即可运行。

## 发布与 CI

推送 `main` 后由 GitHub Actions 自动发布，产物为 `netease.js`「内容与 `plugins/netease/plugin.js` 完全一致」。发布类型只由 tag 与 GitHub Release 的 Pre-release 标记区分；宿主「检查更新」与「一键更新」按 Release 的 Pre-release 标记与版本号规则选择可接收的产物。

版本号口径：`YYYY.MM.DD` 为日期版本，`YYYY.MM.DD.N` 为同一天第 N 个修订版本；发布日期一律取实际当天「北京时间」，同一天多次发布只递增末尾序号，不发布未来日期版本。`plugin.js` 头部 `@version` 与 `PLUGIN_VERSION` 保持一致。

离线测试：`node tests/netease_stream_test.js`，覆盖免费取流、VIP 匿名无地址、内容与取流请求头隔离、旧接口回退、错误原因与元数据日志、网络失败、`auth.state` 过期识别及扫码 / Cookie 登录后取流；`node tests/netease_user_recent_test.js`，覆盖最近播放解析、去重、无效 id 过滤、默认 30 首截断、接口失败降级与 `user.level` 真实听歌量；`node tests/netease_user_social_test.js`，覆盖 `user.follows` / `user.followers` / `user.events` 的分页去重、错误处理、能力声明、分享文本与图片字段映射；`node tests/netease_liked_test.js`，覆盖喜欢歌曲兜底、喜欢歌单识别与 `playlist.user` 默认参数；`node tests/netease_audit_test.js`，覆盖专辑搜索、播客节目与最近收听映射、播客搜索本地分页、歌单收藏与排序、收藏歌手 / 专辑校验、账号听歌量与异常响应处理；`node tests/netease_login_test.js`，覆盖扫码 `type=1` 与 `chainId`、`deviceId` 持久化复用、短信发送参数、EAPI 加密登录、Cookie 持久化、请求环境与 `8821 / 8822` 风控及版本错误映射，并验证登录失败不自动重试、不重置 `deviceId`、不清空已有 Cookie。

## 免责声明

1. **用途限制**：本仓库及插件仅供技术研究学习及交流使用，严禁用于任何商业用途或非法牟利行为。
2. **商标与版权**：文中提及的 网易云音乐 等商标及产品名称，其商标权与著作权均归其合法所有者所有。
3. **第三方实现**：本插件与网易云音乐官方无任何隶属关系；在线接口为个人学习实现，不保证可用性与持续兼容，使用风险由使用者自行承担。