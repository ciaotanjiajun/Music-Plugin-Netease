# 音乐插件仓库

「音乐」播放器的官方 JavaScript 在线源插件，与主程序仓库
[`ciaotanjiajun/music`](https://github.com/ciaotanjiajun/music) 完全分离。
每个源独占一个文件夹：`plugins/<id>/plugin.js`，同一份脚本在 Windows 与 Android 宿主上运行。

## 已发布插件

| 插件 id | 名称 | 脚本 |
| --- | --- | --- |
| `netease` | 网易云音乐 | [`plugins/netease/plugin.js`](plugins/netease/plugin.js) |

## 下载 / 安装

- 应用内「设置 → 插件 → 安装官方网易云插件」会自动从本仓库最新 Release 下载 `netease.js`。
- 手动安装地址：
  `https://github.com/ciaotanjiajun/music-plugins/releases/latest/download/netease.js`
- 也可以在播放器里「从地址导入」或「从文件导入」该 `.js`。

## 发布

推送 `main` 后由 GitHub Actions 自动执行：

1. 读取 `plugins/netease/plugin.js` 头部的 `@version`；
2. 创建或更新 tag 为 `netease-v<version>` 的 Release；
3. 上传资产 `netease.js`（内容与 `plugins/netease/plugin.js` 完全一致）。

宿主的「检查更新 / 一键更新」直接拉取 `releases/latest/download/netease.js` 并比较 `@version`。