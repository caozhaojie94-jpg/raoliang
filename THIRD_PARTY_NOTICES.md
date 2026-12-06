# 第三方组件与许可 / Third-party notices

本项目（RaoLiang / 绕梁）自身代码以 MIT 许可发布，见 [LICENSE](LICENSE)。
下面是被打包或运行时依赖的第三方组件。

## 运行时

| 组件 | 用途 | 许可 |
| --- | --- | --- |
| [Electron](https://github.com/electron/electron) | 桌面外壳 | MIT |
| [React](https://github.com/facebook/react) | 界面 | MIT |
| [Vite](https://github.com/vitejs/vite) | 构建 | MIT |
| [msedge-tts](https://github.com/Migushthe2nd/MsEdgeTTS) | 在线语音（调用 Edge Read Aloud 接口） | MIT |
| [Piper](https://github.com/rhasspy/piper) | 离线语音推理（`piper.exe` / 2023.11.14-2） | MIT |
| [espeak-ng](https://github.com/espeak-ng/espeak-ng) | Piper 的音素化（随 Piper 分发） | GPL-3.0 |
| [onnxruntime](https://github.com/microsoft/onnxruntime) | Piper 的推理运行时 | MIT |

## 离线音色模型（重要）

Release 里的免安装包包含 **zh_CN-huayan-medium** 音色模型（约 60 MB），来自
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices)。

该模型的训练数据集是 [PlayVoice/HuaYan_TTS](https://github.com/PlayVoice/HuaYan_TTS)，
其模型卡明确标注 **License: Unknown**。也就是说，本项目**无法为这个音色模型声明许可**。

- 如果你只是个人使用 / 学习，一般没有实际风险；
- 如果你打算商用或再分发，请先自行确认该数据集与模型的授权，或换用许可明确的音色；
- 版权方如有异议，请开 Issue，我会立即从 Release 中移除该模型。

不使用离线音色时，程序会自动回退到 Windows 自带的 SAPI 语音（系统组件，不随本项目分发）。

## 在线语音

在线模式调用 Microsoft Edge 浏览器的「大声朗读」接口，该接口由微软提供，属于非官方公开接口，
本项目不附带任何微软的语音资源，也不对其可用性作出保证。请遵守微软的服务条款，不要用于
高频批量调用或商业用途。

## 字体与图标

界面使用系统字体栈（Segoe UI / 苹方 / 微软雅黑），不打包任何商业字体。
应用图标由本项目生成（`brand/`、`public/icons/`、`build/app.ico`），随 MIT 许可发布。
