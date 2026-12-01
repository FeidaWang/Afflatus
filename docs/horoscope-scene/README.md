# 星见寺 M0 画质基线

打开 [静态对照页](compare/index.html)。左栏可切换亮灯和灭灯，右栏保留真实网页的面板、渐变遮罩和星盘。点图查看原始分辨率。M0 的六张 Cycles 图待站主确认。

## M0 实测

| 机位 | 连跑两次有差异的像素（共 2,073,600） | 桌面帧间隔 P50 / P95 |
| --- | ---: | ---: |
| 鸟居入口 | 0 | 8.3 / 8.6 ms |
| 檐下灯笼 | 1，最大通道差 3/255 | 8.3 / 8.8 ms |
| 升空 | 0 | 8.3 / 8.5 ms |

测试设备为 Apple M4 Pro，Playwright Chromium 149.0.7827.55，ANGLE Metal。六张 PNG 的嵌入元数据均记录了对应机位和 256 采样。六张参考原图共 50.96 MB，三张网页截图共 5.16 MB，三张并排 JPG 共 3.10 MB。四个网页 GLB 合计 5.85 MB，含海报与银河贴图的场景资源目录合计 5.94 MB，按十进制计算。

## 重拍网页

在仓库根目录使用项目已有的 Playwright、Vite 和 Playwright 专用 Chromium。脚本启动仅监听回环地址的中文页面预览，为每次运行创建临时浏览器上下文，拦截外部 HTTP 请求。退出时关闭浏览器和预览服务。

```sh
baseline=$(mktemp -d) && node scripts/horoscope-scene-capture.mjs --output "$baseline" && node scripts/horoscope-scene-capture.mjs --stage M0 --compare-to "$baseline" --benchmark
```

截图为 1920×1080、DPR 1。调试接口仅在 Vite 的 `scene-capture` 开发模式且主机为回环地址时启用。测试生辰为 1995 年 1 月 1 日午时，北纬 31.23°、东经 121.47°。升空使用页面表单的实际提交和排盘结果。截图等候场景、机位、字体与浏览器绘制就绪。

`--compare-to` 按解码后的 RGB 像素统计差异，通道误差取值 0–255。`--benchmark` 另在 1440×900、DPR 1 下逐帧重画当前机位，预热 30 帧后记录 120 个相邻动画帧的间隔，写入该阶段的 `frame-times.json`。这项测量包含桌面刷新调度和 WebGL 绘制，范围限于三个固定机位。

后续阶段可用 `--stage M1` 等参数，截图与三张 3840×1080 左右并排的审阅 JPG 落在独立的阶段目录。脚本把已有三张网页图的阶段登记到对照页。左栏始终读取 M0 的 Cycles 参考图。

## 复现 Cycles 参考图

使用 Blender 5.2.1 和本机母场景。从仓库根目录运行以下命令会将六张参考图写入新目录。

```sh
master=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out/master/phase1_shakkei/garden_with_shakkei_v009_pilot_merged.blend && output=$(mktemp -d) && caffeinate -i -s /Applications/Blender.app/Contents/MacOS/Blender -b --disable-autoexec "$master" --python-exit-code 1 -P scripts/horoscope-scene-reference.py -- --output "$output"
```

`--save-as <新文件名.blend>` 可将亮灯场景另存于 `astra-out/derived/desktop/`。本轮副本为 `hoshimi_m0_blue_hour_v001.blend`。可用 `--shots gate eaves rise` 选机位，用 `--lights on off` 选灯光状态。`--draft` 单独用于低采样试光。

- [共享布局](../../src/horoscope/scene/layout.json)记录网页坐标、灯位、垂直视角和桌面镜头偏移。Blender 将三个目标点都投影到画面左起 67%、底起 51.5% 的位置。
- 执行母场景内置季节脚本，选秋季。保留 AgX 和原有对比度，曝光 +2.65 EV。太阳高度 1.2°，冷色天光照亮背光面。十二盏 pack08 提灯使用内置光源、双面散射的和纸和内侧竹圈，寺务所使用窗内的暖色面光源。
- 灭灯切断十二个灯芯、窗内灯和纸面及室内发光，保留同一份几何、天空、机位、曝光和随机种子。升空参考图展示母场景的天空与树冠，星盘属于网页叠加内容。
- 正式输出为每像素固定 256 采样、Cycles 降噪、1920×1080、16 位 RGB PNG。图像已应用显示变换，可用于检视以后烘焙的明暗与光向。后续烘焙所需的线性光照值应从场景取样。
- 渲染简化细分上限为 1。为适应 48 GB 统一内存，屋面和地形的自适应微多边形另限 4 级、2 像素，已高密度建模的树根使用原网格。贴图使用母场景原始分辨率。
