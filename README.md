# 绕梁 · RaoLiang

> 粘贴一段文字 → 合成语音 → 循环播放 → 音频存在本机。

一个 Windows 桌面小工具：把要听的内容粘进去，选一个音色，点一下就能听；适合听书、听说、边干活边循环一段话。

- **在线**：315 个 Edge 神经音色（晓晓、云希、云健…），音质最好，需要联网
- **离线**：内置 Piper 中文音色「花颜」，断网也能合成
- 循环播放、历史音频（搜索 / 重播 / 下载 / 删除）、本地缓存、深浅色、系统托盘

![界面](shots/01-generated.png)

## 功能

| | |
| --- | --- |
| 文本合成 | 最长 2 万字，超过 1200 字按句子分段合成后拼成整段 |
| 在线音色 | 315 个，可搜索；默认中文「晓晓」 |
| 离线音色 | Piper「花颜」，完全本地推理，不联网 |
| 语速 | 0.5× / 0.75× / 1× / 1.25× / 1.5× |
| 循环播放 | 默认开启，播完自动从头重播 |
| 历史音频 | 存在 IndexedDB，可搜索、重播、下载、删除；相同文本自动复用缓存 |
| 外观 | 跟随系统 / 浅色 / 深色，右上角切换，记住选择 |
| 托盘 | 关闭窗口最小化到托盘、右键退出 |
| 字幕视频 | 历史音频每行多一个字幕按钮：导出 720×1280 竖屏 MP4，字幕烧录在画面里，手机相册/微信直接能看（在线按词对齐，离线按句估算） |
| 歌词导出 | 再点音符按钮：导出 `-歌词.zip`，里面有带内嵌歌词（USLT + SYLT）的 MP3、同名 `.lrc`（安卓音乐播放器滚动歌词）和 `.srt`（VLC / PotPlayer 字幕） |

## 下载

到 [Releases](https://github.com/caozhaojie94-jpg/raoliang/releases) 下载 `RaoLiang-*-x64.zip`，解压到任意文件夹（建议英文路径），双击 `绕梁.exe` 即可，不需要安装、不需要 Node。

> 程序没有数字签名，第一次运行 Windows 可能弹「已保护你的电脑」，点 **更多信息 → 仍要运行**。

## 从源码运行

```bash
pnpm install
pnpm dev          # 浏览器开发模式：API :8787 + Vite :5173
pnpm desktop      # 用 Electron 跑桌面外壳
pnpm build        # 构建前端
pnpm dist:win     # 打包免安装目录 / 安装包到 release/
```

离线语音需要额外下载引擎和模型（约 97 MB，不进 Git，也不随仓库分发）：

```bash
pnpm piper        # 下载 piper.exe + zh_CN-huayan 模型到 vendor/piper
```

没有 `vendor/piper` 时，离线模式会自动回退到 Windows 自带的 SAPI 语音（慧慧），功能可用但音质一般。

导出字幕视频需要 ffmpeg（约 105 MB，同样不进 Git）：

```bash
pnpm ffmpeg       # 下载 ffmpeg.exe 到 vendor/ffmpeg
```

没有它时历史里不会出现字幕按钮，其余功能不受影响。

## 项目结构

```
electron/        Electron 主进程：窗口、托盘、本地服务、日志
server/          本地 HTTP 服务：/api/tts、/api/voices、/api/engines
  edge.mjs        在线语音：Edge Read Aloud，长文本分片
  piper-tts.mjs   离线语音：Piper，处理中文路径 / stdout 文本模式等坑
  system-tts.mjs  SAPI 兜底
  timeline.mjs    字幕时间轴：词边界 → 分句字幕；无时间戳时按字数估算
  video.mjs       调 ffmpeg 把字幕烧进 720×1280 MP4
src/             React 界面（无 UI 框架，手写 iOS 风格 CSS）
scripts/         dev / e2e / 健康检查 / 图标生成 / 离线引擎下载
brand, public, build  图标与品牌资源
```

## 几个实现上的坑（供后来者参考）

1. **浏览器不能直接调 Edge TTS**：有 CORS，而且接口要求 UA 是 Edge。所以页面只跟 `127.0.0.1` 说话，由 Node 代理去握手微软。
2. **Piper 的 stdout 是文本模式**：`-f -` 会把 PCM 里的 `0x0A` 撑成 `0x0D 0x0A`，听起来就是一片噪音。现在改为写真实文件再读入内存，失败时回退到 stdout 并做 CRLF 还原。
3. **Piper 不认非 ASCII 路径**：程序目录含中文时会以 `0xC0000409` 崩溃，所以会把引擎镜像到 `%LOCALAPPDATA%\RaoLiang\engine` 再运行。
4. **Electron 主进程 ESM + asar** 在部分环境加载失败，现在用 `asar: false` 的目录形态打包。

## 已知限制

- 在线语音依赖微软的非官方接口，可能被风控或改动；离线模式不受影响。
- 没有代码签名，首次运行需要手动放行。
- NSIS 安装包在部分 Windows 上会被系统策略静默拦截（本项目遇到过），所以只提供免安装 zip。
- 文本不会上传到任何自建服务；唯一的对外请求是微软的语音合成接口。

## 数据与隐私

- 音频与历史：`%APPDATA%\绕梁`（IndexedDB）
- 设置：`%APPDATA%\绕梁\settings.json`
- 删除程序文件夹不影响历史；想彻底清理就删掉上述目录

## 许可

代码以 [MIT](LICENSE) 发布。第三方组件与离线音色的授权情况见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

在线语音接口由微软提供，本项目不附带其资源；请勿用于高频批量调用或商业转售。
