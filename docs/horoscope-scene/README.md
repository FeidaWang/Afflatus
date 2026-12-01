# 星见寺画质对照

打开 [静态对照页](compare/index.html)。左栏可切换亮灯和灭灯，右栏保留真实网页的面板、渐变遮罩和星盘。点图查看原始分辨率。默认展示 M1，也可切换到 M0 网页基线。

## M1 桌面档

四个独立 GLB 共 **23,316,220 字节**。48 张不同的 KTX2 贴图均有完整 mip 链。近景苔地、踏石、朱漆、树皮、木纹、端面年轮、屋面与和纸使用 2K，枝叶、远杉树皮、基石与杂木使用 1K。颜色为 ETC1S，切线空间法线为 UASTC。粗糙度与表面高度合存在数据图中。[逐张贴图字节数与 GLB 哈希](compare/M1/textures.md)

| 机位 | 1920×1080 主画面提交三角面 | 1440×900 帧间隔 P50 / P95 | 200% 局部，左 Cycles、右网页 |
| --- | ---: | ---: | --- |
| 鸟居入口 | 912,897 | 8.3 / 8.6 ms | [朱漆和树皮、踏石、苔地](compare/M1/gate-200.png) |
| 檐下灯笼 | 810,131 | 8.3 / 9.1 ms | [檐下板材、墙板、和纸](compare/M1/eaves-200.png) |
| 升空 | 861,387 | 8.3 / 9.3 ms | [枫叶、枝梢、远景针叶](compare/M1/rise-200.png) |

同一台 M4 Pro 上，最后两轮三机位截图逐像素一致。将画外网格和所有实例也计入，含星盘的整场上界为 913,991 个三角面。[测量记录](compare/M1/frame-times.json)

200% 局部里能辨认朱漆磨损、花岗岩边缘、檐板分缝及灯纸肋纹。苔面仍显细碎，Cycles 中成团的明暗更清楚。木墙细纹对比度偏低，檐下视角只能看到部分屋面叠层。升空时叶缘仍有阶梯。桌面阴影深度偏移做了单项校准，消除了朱漆柱上明显的自投影横纹。动态叶缘闪烁留待运动检查。

### 重建桌面资源

本机的入口为 `astra-out/derived/desktop/export-desktop.sh`。从网页仓库也可用同一份源脚本运行。

```sh
scripts/horoscope-desktop/export-desktop.sh /Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out
```

脚本使用本机 Blender 5.2.1 及其 OpenImageIO、NumPy，Basis Universal 2.50，glTF Transform 4.5.1 和 meshoptimizer 1.3.0。Node 工具位于 `derived/desktop/export-tools/node_modules`。导出依次执行秋季材质烘焙、分对象网格求值、KTX2 编码、meshopt 封装及最终文件检查。临时数据和输出均位于 `derived/desktop/`。本轮从该入口独立重跑后，四个 GLB 均与网页目录的文件逐字节一致。

桌面沿用母场景的苔丘高度、端面年轮、树木位置和构件 UV。贴近入口的松树保留细枝和针束。宽度小于 650 像素、节流模式、低内存、低核心数、软件渲染及纹理尺寸受限的设备使用原手机档。正式构建的本地预览验证了 649 和 650 像素边界、低内存桌面、桌面文件失败后的回退及五种情况下的完整排盘。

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
baseline=$(mktemp -d) && node scripts/horoscope-scene-capture.mjs --stage M1 --output "$baseline" && node scripts/horoscope-scene-capture.mjs --stage M1 --compare-to "$baseline" --details --benchmark
```

截图为 1920×1080、DPR 1。调试接口仅在 Vite 的 `scene-capture` 开发模式且主机为回环地址时启用。测试生辰为 1995 年 1 月 1 日午时，北纬 31.23°、东经 121.47°。升空使用页面表单的实际提交和排盘结果。截图等候场景、机位、字体与浏览器绘制就绪。

`--compare-to` 按解码后的 RGB 像素统计差异，通道误差取值 0–255。`--benchmark` 另在 1440×900、DPR 1 下逐帧重画当前机位，预热 30 帧后记录 120 个相邻动画帧的间隔，写入该阶段的 `frame-times.json`。这项测量包含桌面刷新调度和 WebGL 绘制，范围限于三个固定机位。

复现历史 M0 网页可使用提交 `9f0add0c`。后续阶段可用 `--stage M2` 等参数，截图与三张 3840×1080 左右并排的审阅 JPG 落在独立的阶段目录。脚本把已有三张网页图的阶段登记到对照页。左栏始终读取 M0 的 Cycles 参考图。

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
