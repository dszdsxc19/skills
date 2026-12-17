---
title: Agent 制作视频的工具链：画面、动画、配音与渲染
created: 2026-12-17 14:46:25
type: knowledge
classification: area
classification_basis:
  - 服务于持续的代码动画、产品演示和视频剪辑创作
  - 从已完成的短片提取可复用的工具组合与选型依据
long_term_value: high
long_term_value_basis:
  - 区分画面绘制、动作计算、视频渲染与媒体处理，便于按镜头选择工具
  - 保留实际输入输出、复现命令与替换边界，便于局部改片
tags:
  - 视频创作
  - Agent
  - HyperFrames
  - Remotion
  - GSAP
  - FFmpeg
aliases:
  - Agent 视频制作工具栈
  - Agent 制作视频的最佳实践：从创意到成片的分工与交付
  - HyperFrames 与 GSAP：代码动画的时间轴与渲染实践
source:
  - https://github.com/heygen-com/hyperframes
  - https://github.com/heygen-com/hyperframes/blob/main/skills/hyperframes/references/runtimes.md
  - https://github.com/heygen-com/hyperframes/blob/main/docs/packages/cli.mdx
  - https://www.remotion.dev/docs/parameterized-rendering
  - https://www.remotion.dev/docs/player/
  - https://gsap.com/docs/v3/GSAP/Timeline/
  - https://github.com/rany2/edge-tts
  - https://github.com/ggml-org/whisper.cpp
  - https://ffmpeg.org/ffprobe.html
---

# Agent 制作视频的工具链：画面、动画、配音与渲染

做《做得慢，就是做得快》这样的二维动画短片，画面用 **JavaScript + Canvas 2D**，时间轴用 **GSAP**，配音用 **Edge TTS**，配乐和音效用 **Python + NumPy**，最后用 **HyperFrames + Chromium + FFmpeg** 输出 MP4。Codex 负责写剧本和程序、运行这些工具、看渲染结果并修改工程。

只做无声的二维动效，可以从 **Canvas 2D + 原生 JavaScript + HyperFrames** 开始。已有旁白和音乐就直接接入音频文件。需要编排大量先后、并行和重叠动作时，再加入 GSAP。

## 这支片实际用了哪些工具

| 工具 | 在片中完成的工作 | 对应文件或结果 |
| --- | --- | --- |
| **Codex** | 把观点写成「一小时六份方案」的故事，编写画面与声音程序，调用命令行，依据抽帧修改转场 | `剧本与分镜.md`、`story.json` 和工程源码 |
| **HTML / CSS** | 定义竖屏画布、加载字体和脚本、挂载音轨，声明尺寸、帧率和时长 | `index.html` |
| **[Canvas 2D](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D)** | 浏览器自带的绘图接口。用路径、色块和文字绘制人物、钟面、纸飞机、山脊及字幕 | `art.js` 里的 `person()`、`clockFace()`、`plane()` |
| **原生 JavaScript** | 根据时间计算摆臂、抬腿、围巾摆动、纸张位置、镜头切换和字幕显隐 | `scenes.js` 的 `renderAt(seconds)` 调用绘图函数 |
| **[GSAP](https://gsap.com/docs/v3/GSAP/Timeline/)** | 动画库。本片只让播放位置从 0 变到 73.9 秒，更新时调用绘制函数 | `gsap.min.js`、`index.html` 中的 `timeline` |
| **[edge-tts](https://github.com/rany2/edge-tts)** | Python 客户端调用在线语音合成服务，取得普通话旁白和词级时间。原片音色为 `zh-CN-YunxiNeural` | `voice/` 下的分句 MP3 和时间数据 |
| **Python + [NumPy](https://numpy.org/doc/stable/)** | `voice.py` 拼接语音和停顿、计算字幕时间；`sound.py` 编排钢琴单音，合成钟声、翻纸声和落笔声 | `voice.wav`、`timing.js`、`字幕.srt`、`piano.wav`、`foley.wav` |
| **[HyperFrames](https://github.com/heygen-com/hyperframes)** | 视频合成框架。读取 HTML 工程，按帧定位动画，调度浏览器抓帧、音轨处理和导出 | `check` 检查工程，`snapshot` 生成静帧，`render` 输出 MP4 |
| **Chromium** | HyperFrames 调用的无头浏览器。执行 JavaScript，加载字体，把 Canvas 指令画成像素 | 每个采样时刻的画面 |
| **[FFmpeg](https://ffmpeg.org/)** | 解码语音和钢琴采样，混合旁白、配乐、音效；处理视频编码、封装、抽帧和响度检测 | `mix.wav`、成片、封面和检查用拼图 |
| **[ffprobe](https://ffmpeg.org/ffprobe.html)** | 读取导出文件的实际视频和音频参数，不改文件 | 分辨率、帧数、编码、采样率和音画时长 |
| **[whisper.cpp](https://github.com/ggml-org/whisper.cpp)** | 用本地 `whisper-cli` 把合成旁白反向转写，核对漏句、数字和读音疑点 | 检查用转写；本片正式字幕来自原稿和合成时间戳 |

**运行环境**：Node.js 运行 HyperFrames CLI，[uv](https://docs.astral.sh/uv/concepts/projects/run/) 管理 Python 脚本依赖。Canvas 2D 是浏览器接口，GSAP 是项目引用的库，`voice.py` 和 `sound.py` 是为本片编写的脚本，都不需要另开一个桌面编辑器。

## 哪些工具直接相连

```mermaid
flowchart TB
    Agent["Codex：剧本与程序"] --> Text["story.json：台词与停顿"]
    Agent --> Draw["JavaScript + Canvas 2D"]
    Text --> Voice["edge-tts + voice.py"]
    Voice -->|旁白与时间| Audio["NumPy + FFmpeg：配乐与混音"]
    Voice -->|timing.js| Draw
    Voice --> Subs["字幕.srt"]
    Draw --> Page["index.html + GSAP"]
    Audio -->|mix.wav| Page
    Page --> Render["HyperFrames 调度 Chromium 抓帧"]
    Render --> Encode["FFmpeg 编码与封装"]
    Encode --> Film["成片 MP4"]
    Film --> Inspect["ffprobe 查参数，FFmpeg 抽帧"]
    classDef main fill:#dbeafe,stroke:#3b82f6,color:#1e40af,stroke-width:1.5px
    classDef support fill:#f1f5f9,stroke:#94a3b8,color:#334155
    classDef done fill:#dcfce7,stroke:#22c55e,color:#166534
    class Agent,Voice,Draw,Audio,Page,Render,Encode main
    class Text,Inspect support
    class Film,Subs done
```

**字幕有两条输出路径。** `voice.py` 从同一份句段时间生成 `timing.js` 和 `字幕.srt`。视频里的字幕由 `scenes.js` 读取前者直接绘制；后者供播放器或剪辑软件使用。只改 SRT，画面里的错字不会变。

**声音也有两层。** `sound.py` 用 Alexander Holm 的 Salamander Grand Piano V3 单音采样移调、编曲，用数学波形和噪声做拟音，再调用 FFmpeg 混成一条 `mix.wav`。HyperFrames 在本片中接收的是这条混音。重混时保留三条原始音轨，避免把人声和音乐从成片里重新分离。

## 同一帧中，GSAP、Canvas 和 HyperFrames 各做什么

以第 **34.93 秒**的钟面为例。这个镜头从 34.39 秒到 35.47 秒，把数字从 100% 降至 20%，同时展开一个 72° 的红色扇形。

| 工具 | 这一刻实际做的事 |
| --- | --- |
| HyperFrames | 定位到要输出的时刻。30 fps 下，最接近 34.93 秒的是从零计数的第 1048 帧，约 34.933 秒 |
| GSAP | 将已注册时间轴的播放位置映射为秒数。工程也监听 `hf-seek`，两条入口共用 `drawFrame()`，相同时刻去重 |
| JavaScript | 在 34.93 秒算出动作进度为一半，数字显示 60%，扇形展开 36° |
| Canvas 2D 与 Chromium | 按这些值画出文字、钟面和扇形，浏览器生成这一帧的像素 |
| FFmpeg | 编码连续画面，与混音一起封装为 MP4 |

**决定是否使用 GSAP，看动作之间的关系。** 人物跑步、围巾摆动这类连续变化，直接写成时间函数即可。汽车停稳后推镜、推镜结束再开门、车名提前淡入，适合用 GSAP 时间轴表达先后和重叠。车门绕哪儿转由绘图代码或三维模型决定。只让 `playhead.seconds` 匀速递增时，也可以按 HyperFrames 的[逐帧定位接口](https://github.com/heygen-com/hyperframes/blob/main/skills/hyperframes/references/runtimes.md)直接绘制。

## HyperFrames 和 Remotion，Agent 怎么选

**从一句想法开始，每次都要设计新镜头，优先用 HyperFrames。已有 React 组件库，需要把预览和渲染接进产品，优先用 Remotion。** 两者都能让 Agent 写动画、改参数、抽帧和批量出片。选型时先看下一条视频要复用什么。

| 对比项 | HyperFrames | Remotion |
| --- | --- | --- |
| Agent 主要改什么 | HTML 页面、样式和动画脚本，可直接沿用 Canvas、SVG 和 GSAP | React 组件、镜头序列和输入参数，可沿用现有 TypeScript 工程 |
| 时间如何表达 | 片段用秒标记起点和时长，运行时定位时间轴或触发 `hf-seek` | 用 [`useCurrentFrame()`](https://www.remotion.dev/docs/use-current-frame) 取得帧号，根据帧率和输入计算画面 |
| 如何检查改动 | [`check` 和 `snapshot`](https://github.com/heygen-com/hyperframes/blob/main/docs/packages/cli.mdx) 检查工程、按秒抽帧 | Studio 预览，[`still --frame`](https://www.remotion.dev/docs/cli/still) 按帧号生成静帧 |
| 如何复用和批量出片 | 复用 HTML 子合成，把标题、图片等声明为变量；`--batch` 按数据行渲染 | 复用组件，用 [Props 和 Schema](https://www.remotion.dev/docs/parameterized-rendering) 约束输入，`calculateMetadata` 根据数据计算片长和尺寸 |
| 如何接入业务系统 | 已有 HTML 模板时，任务脚本可直接传变量、调用 CLI 并收集输出 | React 页面用 [Player](https://www.remotion.dev/docs/player/) 预览，服务端用 [`renderMedia()`](https://www.remotion.dev/docs/renderer/render-media) 渲染，复用同一套组件和输入 |
| 项目许可 | [Apache 2.0](https://github.com/heygen-com/hyperframes/blob/main/LICENSE) | [Remotion License](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)，企业接入前按使用主体核对条款 |

### 同一个改片需求，两套工具怎么做

红围巾短片在第 15 秒附近出现过「×6」和「选哪份？」叠字。按 30 fps 计算，检查切点前后各 0.2 秒，两个框架看的是同一组三帧：

- **HyperFrames**：Agent 调整 `scenes.js` 里两段文字的显隐区间，用 `hyperframes snapshot --at 14.8,15,15.2` 复查。
- **Remotion**：若用 React 重做这个镜头，Agent 会调整两段文字的透明度或 `Sequence` 起止帧，用 `remotion still` 分别检查全片第 444、450、456 帧（从 0 计数）。

原片已有 `renderAt(seconds)` 和可复用的人物绘制函数。继续用 HyperFrames 就能改好这个镜头，迁移到 React 不会自动消除叠字。

### 批量车型视频，什么时候值得用 Remotion

- **同一套版式，换车型名、封面和价格**：已有 HyperFrames 模板就继续用。声明变量后，Agent 生成每款车一行的 JSON，调用 `hyperframes render --batch rows.json --output "renders/{name}.mp4"`。批量本身不是迁移理由。
- **每款车的镜头组合和片长都可能变化，编辑还要在网页上调参数看预览**：若产品已有 React 技术栈，优先评估 Remotion。把外观、内饰、参数对比做成组件，Agent 提交车型数据和镜头顺序，预览与导出使用同一份输入。

两种方案都先试一款名称很长的车和一款缺内饰素材的车。检查标题会不会溢出、缺失镜头能否按约定跳过、字幕和音轨是否仍与片尾对齐。已有模板能通过这些检查，就优先复用。

## 换一种视频，换哪些工具

以下是选型建议。原片没有使用 Blender、Three.js、Remotion 或 AI 生图、生视频模型。

| 要做的视频 | 推荐组合 | 取舍 |
| --- | --- | --- |
| 个人观点、二维角色动画 | Canvas 2D + JavaScript + HyperFrames，按需加 GSAP | 人物固定、动作可复用，改台词时可以只调相关镜头 |
| 文字、图表、产品界面动效 | HTML/CSS + SVG + GSAP + HyperFrames | 用浏览器排文字，单独控制图标、路径和文字块，便于替换数据 |
| 三维汽车展示 | Blender 建模、拆部件与设转轴；[Three.js](https://threejs.org/) 加载模型；GSAP 控制相机与部件；HyperFrames 导出 | 需要网页场景和动态标注时用这套组合。若 Blender 已完成运镜和渲染，直接用渲染片段做后期 |
| 已有 React 组件的批量视频 | React + [Remotion](https://www.remotion.dev/docs/) + FFmpeg | 复用组件和数据模板。Remotion 与 HyperFrames 承担相近的合成任务，通常选一个 |
| 已有实拍、访谈或录屏 | whisper.cpp + FFmpeg + ffprobe | 先转写定位原话，再裁切、拼接、混音。需要动态图示时再加入网页渲染 |
| 已有图片或生成视频片段 | 素材文件 + HyperFrames 或 FFmpeg | 图片和视频模型负责出素材，精确数字、字幕、标注和片尾留给代码合成 |

## 在本片工程里调用哪些命令

以下命令对应示例工程的 HyperFrames `0.10.17` 和 GSAP `3.15.0`。请在包含 `index.html` 的视频工程目录中执行，按实际镜头时间调整抽帧点。示例影片和素材未随技能分发。

**只改画面**：保留 `timing.js` 和 `mix.wav`，无需重新配音。预览、检查、抽帧与导出可分别调用。

```sh
hyperframes preview
hyperframes check --strict
hyperframes snapshot --at 14.8,15,15.2,34.39,34.93,35.47
hyperframes render --fps 30 --workers 4 --quality looks --crf 17 --output film.mp4
```

**换旁白或改台词**：修改 `story.json` 或 `voice.py` 中的音色，再生成语音、字幕时间和混音。只改配乐或拟音时，单独运行第二条。

```sh
uv run --no-project --with edge-tts==7.4.2 --with numpy==2.5.5 python voice.py
uv run --no-project --with numpy==2.5.5 python sound.py
```

新合成的台词会发给在线语音服务。需保密的稿件可用本地录音或获准的离线语音工具。换声后对照 `timing.js` 更新 `index.html` 中画面和音轨的时长，并核对 `scenes.js` 与 `sound.py` 中写死的秒数，再重新导出。

**检查编码文件**：`ffprobe` 查参数，FFmpeg 测响度和真峰值。

```sh
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,duration,nb_frames,sample_rate,channels -of json film.mp4
ffmpeg -hide_banner -i film.mp4 -vn -af ebur128=peak=true:framelog=verbose -f null -
```

原片实测：H.264，1080 × 1920，30 fps，2,217 帧；AAC 双声道，48 kHz；音视频均为 73.9 秒。自动检查之外，仍要回看切点和试听成片。原片第 15 秒附近的两段文字叠在一起，是从 MP4 抽帧看出来的，修的是 `scenes.js`，没有重做旁白和配乐。
