# 星见寺画质对照

打开 [静态对照页](compare/index.html)。默认展示 **M6.3**，左侧为 M0 Cycles，右侧为同机位 WebGL 画布。历史 M0–M6.1 的整页截图仍保留面板和渐变。此前基于整页图的亮度吻合只适用于当时的网页合成效果。

## M6.3 杉林轮廓与池岸落叶

M0 秋季场景在园外放置了 69 棵杉树。M6.2 同时绘制了这些实例及全景里的同一排杉树，靠近鸟居时可见错开的树梢。现从 M0 派生副本重烘 4096×2048 背景，其中保留远山及其余 52 株借景树。44 株 A 型杉和 25 株 B 型杉以母场景的原始位置、朝向和缩放在网页里绘制。池面镜像和材质预过滤反射读取另一张 1024×512 的完整树林全景，两张图分别使用各自的天空遮罩。[隐藏与显示实时杉树的同位图](compare/M6.3/forest-isolation.png)

近杉和远杉的针叶簇绕各自中心展开，枝层仍贴合木质骨架。远杉按透过率累积单层过滤后的覆盖率，去除了多层针叶反复落在同一组抗锯齿样本上形成的规则亮点。近树保留 M5 的风摆、叶缘余量和动态投影。下表取 1920×1080 画布的原始像素。相邻亮度差为区域内横向、纵向相邻像素的平均绝对 Y′ 差。暖色占比按 8 位 sRGB 的 R−G≥12、G−B≥5、R≥45 统计，包含该矩形内所有物体。

| 同位区域 | M0 Cycles | M6.2 | M6.3 |
| --- | ---: | ---: | ---: |
| 入口三棵远杉，相邻亮度差 | 4.51 | 8.72 | 4.49 |
| 檐下杉冠，相邻亮度差 | 1.69 | 4.13 | 1.86 |
| 檐下杉冠，22,000 个源像素中的纯黑像素 | 0 | 5 | 0 |
| 池岸落叶最密处，暖色占比 | 40.05% | 23.89% | 38.33% |
| 整段池岸，暖色占比 | 7.02% | 6.95% | 11.29% |

庭园沿用 M5 的 31,773 个实例位置，按母场景逐片带入尺寸、色素、卷曲和腐叶分配。普通落叶按形状和空间位置分组实例化，枫叶使用原图集，樱叶、榉叶、栎叶、松针和细枝使用各自的简化立体轮廓。529 片石上、水面及指定近景落叶沿用原型网格。[来源形状、色素与卷曲计数](compare/M6.3/scatter.json) · [远杉](compare/M6.3/forest-progression.png) · [檐下树冠](compare/M6.3/crown-progression.png) · [池岸](compare/M6.3/bank-progression.png) · [踏石近景](compare/M6.3/litter-contact.png) · [测点及完整数据](compare/M6.3/canopy-bank.json)

鸟居的密集落叶带已恢复红、橙、黄的层次，周围仍有偏密、偏锐的小叶；近看踏石，叶底的接触阴影偏弱。檐下原取样顶排三格的亮灯和灭灯都在参考 ±15% 内，但 200% 裁图中穿过杉冠的屋檐底面仍偏暖、偏暗。升空终点是星盘夜空，可比的枝叶边缘仍比蓝调参考硬。三机位各复拍两轮，三张静态图逐像素一致。另以 960×540、全风强比较静止和推镜各 30 对相邻帧，过滤覆盖率的叶缘 RMS 为 4.74／27.56，同段硬裁切为 24.58／77.66。[亮灭取样](compare/M6.3/reference-luma.json) · [动态与地表检查](compare/M6.3/review-audit.json)

[鸟居全幅](compare/M6.3/gate-pair.jpg) · [檐下全幅](compare/M6.3/eaves-pair.jpg) · [升空全幅](compare/M6.3/rise-pair.jpg)

### 帧时间、资源与复现

在 Apple M4 Pro、隔离 Chromium 149、ANGLE Metal 上，以 1440×900、DPR 1 预热 30 帧，记录 120 个间隔。表中的主通道面数在 1920×1080 单独统计。开关阴影的两组 P95 包含刷新调度，不能将差值直接视作 GPU 阴影耗时。

| 机位 | 主通道三角面 | 镜像刷新额外面数 | 天光／檐灯深度图每次更新面数 | P95 减少动态／全风／全风关阴影，ms |
| --- | ---: | ---: | ---: | ---: |
| 鸟居 | 1,166,378 | 633,713 | 71,454／100,713 | 8.4／8.4／8.5 |
| 檐下 | 805,396 | 0 | 89,454／100,713 | 8.4／8.4／8.4 |
| 升空 | 881,298 | 0 | 89,454／100,713 | 8.4／8.9／8.4 |

正式构建走实际表单，在 DPR 1、2 各测两轮。DPR 2 画布为 2160×1350，首轮入庭／升空 P95 为 8.4／8.5 ms，复测为 9.2／8.4 ms，两轮最大间隔为 16.7 ms。停驻实际重画约 25–26 次/秒。[固定机位及阴影更新](compare/M6.3/frame-times.json) · [正式行程首轮](compare/M6.3/journey-dpr.json) · [独立复测](compare/M6.3/journey-repeat.json)

桌面冷启动场景媒资与解码器合计 **24,950,965 字节**，较 M5、M6.2 少 17,505 字节，距十进制 25 MB 上限余 49,035 字节。计入场景代码、Three.js 和加载器共 25,761,390 字节，整页去重未压缩为 26,314,090 字节。手机场景媒资为 5,941,643 字节。四个手机 GLB 与基线逐字节相同。正式页面验证了 19 种设备和资源情形，含反射全景加载失败后的手机档排盘。正式表单点亮四灯后，直接读取檐下帧缓冲，与固定机位的 2,073,600 个像素相比，39 个有差异，通道平均绝对差为 0.000022。[正式画布交叉验证](compare/M6.3/production-parity.json) · [逐文件大小和哈希](compare/M6.3/resource-audit.json)

```sh
node scripts/horoscope-scene-capture.mjs --stage M6.3 --benchmark
npm run build
node scripts/horoscope-desktop/journey-benchmark.mjs docs/horoscope-scene/compare/M6.3/journey-dpr.json
node scripts/horoscope-scene-smoke.mjs dist docs/horoscope-scene/compare/M6.3/resource-audit.json
```

本次主视图全景的本机派生副本为 `derived/desktop/hoshimi_m63_woodland_v001.blend`。复用 M3 的完整树林 EXR 和第一个 M0 秋季蓝调副本，以下命令另存一次渲染。落叶使用 M5 的提取步骤取得 `litter-forms.json` 和 `litter-tail.json`，再执行 `foliage-scatter.mjs`，本轮两次封装的二进制文件哈希相同。

```sh
astra=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out
derived="$astra/derived/desktop"
blender=/Applications/Blender.app/Contents/MacOS/Blender
bpython=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13
name="hoshimi_m63_woodland_$(date +%s)"
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/panorama.py -- --name "$name" --geometry-cedars &&
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/$name.blend" --python-exit-code 1 -P scripts/horoscope-desktop/panorama-mask.py &&
"$bpython" scripts/horoscope-desktop/encode-panorama.py "$derived/$name.exr" public/horoscope-scene "$derived/hoshimi_m3_environment_v002.exr"
```

## M6.2 二次验收整改

桌面主相机、天空和水面使用统一的 AgX 输出。背景和空气透视在线性空间合成，池面读取线性镜像，最终上屏时做一次色调映射。桌面撤去下半屏的深色渐变，使用不透明 WebGL 画布，覆盖率抗锯齿产生的透明样本不会漏出海报。新测量在同一次绘制后直接读取画布。正式构建用真实生辰表单点亮四灯，独立读回檐下帧缓冲，与开发模式的固定画布相比，2,073,600 个像素有 36 个不同，平均通道绝对差为 0.000018。[生产画布交叉验证](compare/M6.2/production-parity.json)

三机位各保留全亮、全灭及全风强固定相位原图。

### 实物表面与 Cycles

| 同位区域 | 仅画布，全亮／全灭 | Cycles，全亮／全灭 |
| --- | ---: | ---: |
| 入口苔地 | 40.27／40.01 | 40.95／40.37 |
| 入口踏石 | 41.81／39.89 | 44.57／43.42 |
| 鸟居朱柱 | 38.98／38.98 | 38.84／38.74 |
| 檐下侧墙木板 | 23.45／1.93 | 22.26／1.81 |
| 窗下木板 | 22.88／7.83 | 22.89／8.01 |
| 纸窗 | 206.64／32.88 | 204.49／33.97 |
| 檐下右侧地面 | 28.47／24.25 | 26.78／22.58 |
| 檐上深阴影，历史名 `roof` | 3.63／0.00 | 3.93／0.00 |

亮度为 8 位 sRGB Y′。沿用历史取样矩形，额外纳入杉冠、纸面、纸窗和右侧地坪。表中每个亮灭取样均在参考的 ±10% 内，包括参考全黑的最暗檐木。隔离复测表明该处原先 0.18 Y′ 的余亮来自环境镜面项。粗糙上部构件按已烘天光可见度衰减镜面反射后，灭灯画布同样读作 0.00。升空终点沿用程序夜空，天空测点为 62.01，蓝调参考为 96.71。[完整测点](compare/M6.2/reference-luma.json) · [入口并排](compare/M6.2/gate-pair.jpg) · [檐下并排](compare/M6.2/eaves-pair.jpg) · [升空并排](compare/M6.2/rise-pair.jpg)

- **植被与入口造型。** 降低针叶直射与透射，补入微弱的散射天光。远杉树冠和树干分别校正展幅，近松按局部边长收细粗干，细枝处的收缩量随边长下降。竹篱恢复竹材底色，路灯支架使用深木色。池岸落叶保留原有落点，靠岸处适度放大并调暖秋色。苔面收敛纤维色差和掠射视差，浅色土斑降低饱和度。远杉形状、岸边落叶分布与参考仍有可见差距。
- **杉冠。** 檐下顶排三格亮灯为 12.96／15.86／57.91，参考为 14.30／17.21／62.29。灭灯为 4.52／14.45／57.80，参考为 5.22／12.78／60.02。六项都在 ±15% 内。200% 局部的 22,000 个源像素中，5 个为纯黑，最大四连通区域为 4 个源像素。针叶细纹比参考硬。[200% 原位对照](compare/M6.2/crown-200.png)
- **灯影与水。** 已烘焙接收面直接保留 Cycles 的天光遮蔽。近相机动态天光只作用于未烘焙植被。锁定树下 0.25 米见方苔地，按世界坐标把同一批样点投影回每个画面。镜头从 12 米到 2 米分六站，Y′ 极差为 0.35，各站开关动态阴影的差均为零。池水加深吸收，池岸同位区域为 58.11，参考为 63.18。纸窗减少偏黄，四灯雾在灯罩外平滑增浓，桌面柱名字面使用受光材质，随灯芯透光和雾变化。[地面推镜、灯雾开关、水面及叶缘实验](compare/M6.2/review-audit.json) · [池岸](compare/M6.2/pond-web.png)

### 分通道几何与真实帧间隔

| 1920×1080 固定机位 | 主相机 | 池面镜像刷新额外 | 天光阴影更新额外 | 檐灯阴影更新额外 |
| --- | ---: | ---: | ---: | ---: |
| 鸟居 | 1,141,364 | 633,713 | 71,454 | 100,713 |
| 檐下 | 815,264 | 0 | 89,454 | 100,713 |
| 升空 | 865,896 | 0 | 89,454 | 100,713 |

M5 起的全场叶缘二次绘制和镜像曾使提交面数超标。现在落叶按六米网格剔除，普通落叶近四面、远两面。远杉按九米网格剔除，使用单次覆盖率绘制。镜像略去落叶、叶缘余量和园外杉实例，保留近树、庭园建筑和清晰环境图。表中主通道在固定相机复用镜像时读取，再强制刷新相减得到镜像代价。阴影数字只在对应深度图更新时计入。[通道与固定机位基准](compare/M6.2/frame-times.json)

正式构建另测真实点击入庭、填写生辰并提交升空。两档设备像素比均使用 1440×900 视口，全风强，无减少动态效果。逐帧记录包括交互开始和到达时的长帧。停驻另外计数默认帧缓冲的实际重绘频率。星盘与题字资源提前初始化，光照、镜像及移动阴影材质在首程前预热。生辰提交先产生四柱，关闭庭园时再排版长篇详批。[首轮](compare/M6.2/journey-dpr.json) · [独立复测](compare/M6.2/journey-repeat.json)

| 正式构建真实行程 | DPR 1 P95／最大间隔，ms | DPR 2 P95／最大间隔，ms |
| --- | ---: | ---: |
| 首轮入庭 | 8.4／10.2 | 8.4／16.6 |
| 首轮升空 | 8.4／10.2 | 8.4／10.2 |
| 复测入庭 | 8.4／10.3 | 8.5／16.7 |
| 复测升空 | 8.4／10.2 | 8.8／10.3 |

DPR 2 两次的画布均为 2160×1350。四个停驻样本为 25.3–25.5 次实际重画/秒。上表记录刷新帧间隔。

### 资源、回退与复现

桌面冷启动场景媒资与解码器为 24,968,470 字节，25 MB 余 31,530 字节。手机场景媒资为 5,941,643 字节。场景实现、three.js 和加载器一并计入为 **25,775,878 字节**，整页去重未压缩文件为 **26,327,996 字节**。手机边界、低内存、低核心数、省流、软件渲染、触屏未知内存、桌面未知内存及九种资源失败均已复测。旧桌面 garden、cedar 两个烘焙源文件移到导出工具目录，正式构建使用 `m5/` 的模型。直接解码现行四个 GLB，近景 171,898 面、最低 65.001 纹素/米，十页 UV 图集无面积重叠。[正式构建资源清单](compare/M6.2/resource-audit.json) · [现行几何哈希与 UV 审计](compare/M6.2/geometry-audit.json)

```sh
node scripts/horoscope-scene-capture.mjs --stage M6.2 --benchmark
npm run build
node scripts/horoscope-desktop/journey-benchmark.mjs docs/horoscope-scene/compare/M6.2/journey-dpr.json
node scripts/horoscope-scene-smoke.mjs dist docs/horoscope-scene/compare/M6.2/resource-audit.json
```

从仓库根目录重查已交付 GLB 的 UV 与顶点 AO：

```sh
desktop=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out/derived/desktop
export HOSHIMI_M2_WORK="$(mktemp -d)" PYTHONDONTWRITEBYTECODE=1
node scripts/horoscope-desktop/verify-lightmaps.mjs "$desktop" --live &&
/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13 scripts/horoscope-desktop/lightmap_verify.py "$desktop" --live --geometry-only
```

## M6.1 和纸灯罩与题字

[亮灭局部对照](compare/M6.1/washi-detail.png) 从左到右为 M0 Cycles、M6、精修。上排亮灯，下排灭灯。原桌面纸壳在题字一侧细分较密，其余圆周的折面在熄灯时尤其明显。现在按原网格的高度和半径重建 44 段圆周，沿十五道竹骨保留浅褶，按纸圈平均原有顶点遮蔽。十二盏灯共享一份纸壳。每盏纸壳由 998 增至 3,696 个三角面。题字沿同一组曲面顶点排布，镜头从侧面升起时，远侧笔画随灯罩轮廓转过去。[近景三档亮度](compare/M6.1/washi-close.png) · [实际排盘题字的两个视角](compare/M6.1/washi-ink.png)

降低纸面反光和法线起伏，分别调节外侧反射与灯芯透过竹骨的光。灯雾从纸壳外逐渐增强，避免近侧雾切片在亮纸上画出圆斑。固定檐下机位的首盏灯取相同的 61×77 像素，逐像素比较三通道与 Cycles 的绝对差，再取平均，量程 0–255。[测点与结果](compare/M6.1/washi.json)

| 首盏檐灯 | M6 平均误差 | 精修后平均误差 |
| --- | ---: | ---: |
| 亮灯纸面 | 7.12 | 5.79 |
| 熄灯纸面 | 29.42 | 14.34 |

纸壳左缘 115 条扫描线的平均偏差由 0.75 降至 0.71 像素。熄灯后纸面平均 RGB 已接近参考，左右明暗分布仍有差异，灯帽和吊丝的暖反光也比参考弱。[檐下全图](compare/M6.1/eaves-pair.jpg) 中变化最明显。[入口](compare/M6.1/gate-pair.jpg) 主要改变远处的路灯和檐灯，踏石仍偏亮。[升空终点](compare/M6.1/rise-pair.jpg) 与 M6 截图逐像素相同，程序夜空仍比参考暗。

正式构建按 M6 口径，桌面冷启动场景媒资与解码器为 **24,968,470 字节**，距 25 MB 余 31,530 字节。场景实现 JS 另计 53,381 字节，增加 1,847 字节。两项合计 25,021,851 字节。手机冷启动场景媒资为 5,941,643 字节。在同一台 M4 Pro 的隔离 Chromium 上，1440×900、DPR 1，预热 30 帧后记录 120 个间隔。入口、檐下、升空的 P95 在全风强下为 **8.4／8.4／8.5 ms**，减少动态效果时为 **8.8／8.4／8.4 ms**。[帧时间](compare/M6.1/frame-times.json) · [正式构建字节](compare/M6.1/resource-audit.json)

在 M6.1 提交 `69936009` 上复现原始测量。

```sh
node scripts/horoscope-scene-capture.mjs --stage M6.1 --benchmark
npm run build
node scripts/horoscope-scene-smoke.mjs dist docs/horoscope-scene/compare/M6.1/resource-audit.json
```

## M6 灯光与阴影

[固定机位对照](compare/index.html#stage=M6) · [鸟居到檐下](compare/M6/approach.mp4) · [进入灯笼近雾](compare/M6/near-lantern.mp4)

四盏檐灯共用一张 512² 透视深度图。主灯沿灯列的亮度重心小幅移动。木构、纸窗与地面的直接暖光接受五点软阴影采样，M2 已烘的间接光保留。地坪另接受少量同源暖光，灯下石面与苔地可分辨随亮度的变化。路灯的表面照明沿用 M2。近镜天光使用一张 768² 正交深度图，中心在相机前方，按纹素对齐，影响自 4.2 米渐退至 8 米。投影枝叶使用 M5 同一段风摆顶点代码。镜头和风相位都静止时复用深度图。

十二盏灯笼各有以灯芯为中心的雾和光晕。沿视线以 20 层采样空间密度，每层由画面几何遮挡。镜头进入雾体时只积累近裁面以内可见的部分。四盏檐灯各有不同的摇曳相位，幅度最多约 ±3%，以同一组权重驱动 M2 灯光层、纸面、共享主灯和雾。减少动态效果时关闭风摆、灯光摇曳和波纹，生辰输入仍触发渐亮。

### 亮灭与软阴影

亮度为同一取样矩形内 8 位 sRGB 的平均 Y′，量程为 0–255。路灯与室内灯常亮时，四盏檐灯同时经过 0、25%、50%、75%、100% 五个亮度。测量时关闭灯雾以隔离表面照明。相同强度的上行和下行取样一致。M0 的亮灭参考同时切换十二盏灯和室内灯。

| 取样面 | 网页全灭 → 全亮 | M0 全灭 → 全亮 | 固定灯常亮时四盏檐灯的增量 |
| --- | ---: | ---: | ---: |
| 檐下木构 | 2.98 → 20.83 | 1.71 → 21.41 | +8.33 |
| 和纸窗 | 36.07 → 192.86 | 33.97 → 204.49 | +1.21 |
| 固定机位右侧地坪 | 22.00 → 22.62 | 22.58 → 26.78 | +0.52 |
| 灯下近地坪，补充机位 | 36.64 → 71.05 | — | +3.70 |

- **共享主灯。** 同位关闭阴影、单次硬采样、五点软采样。檐下 262,600 像素中，硬影和软影的亮度差达到 1 的有约 50,900 个像素。相对无阴影，局部最大暗化由约 108 降至 55。亮灯后纸窗仍偏暗，固定檐下机位右侧地坪只达到 M0 亮灭变化的约六分之一。[檐下三态](compare/M6/eaves-penumbra.png) · [亮灭同位局部](compare/M6/lamp-ramp.png)
- **近镜天光。** 在入庭中段锁定镜头，在两个风相位各拍一对有无天光阴影的画面。扣除枝叶自身移动后，412,500 个取样像素中约 94,800 个因风相位使阴影亮度改变至少 1。地坪和踏石另有硬影与软影对照，148,400 个像素中有 26,243 个亮度差达到 1。[风动投影](compare/M6/sky-wind.png) · [地面三态](compare/M6/ground-penumbra.png) · [取样数据](compare/M6/lighting-audit.json)
- **镜头移动。** 两段视频各 97 帧、960×540、24 fps。沿实际入庭曲线锁定相同相机和风相位，对每帧做实时阴影开关。扣除原画运动后，相邻帧阴影差的全画面平均绝对变化最高为 1.10，出现在近处松枝横穿画面时。近灯视频推进到距第二盏灯芯约 0.24 米，进入雾体后光晕逐渐展开。抽查相邻帧看不到阴影覆盖边界切换、光晕翻转或整片雾层突然消失。两条逐帧记录分别隔离实时阴影和灯雾。[入庭逐帧](compare/M6/approach-trace.json) · [近灯逐帧](compare/M6/near-lantern-trace.json)
- **生辰输入。** 日期使前三灯错峰渐亮，填写或清空时辰只使第四盏渐亮或渐灭。四盏灯单独调光的檐板、窗下木板和灯下地坪，半亮均介于全灭和全亮。运行时方向光强度从 0 提到 8，仍未向烘焙接收面重复累加直接光。[实际表单](compare/M6/birth-input.json) · [逐灯 A/B](compare/M6/lamp-response.json)

### 三机位与帧间隔

| 1920×1080 网页与参考 | 减少动态效果 P95，首轮／复测 | 全风强 P95，首轮／复测 | 全风强、关闭两张实时阴影 P95，首轮／复测 | 与 M0 的差距 |
| --- | ---: | ---: | ---: | --- |
| [鸟居入口](compare/M6/gate-pair.jpg) | 8.9／8.4 ms | 8.4／8.4 ms | 8.4／8.4 ms | 苔地 40.29，参考 40.95。踏石偏亮约 3.2，右侧树线偏疏。 |
| [檐下灯笼](compare/M6/eaves-pair.jpg) | 8.5／8.4 ms | 8.4／8.4 ms | 8.4／8.4 ms | 窗下木板接近参考。纸窗偏暗 11.6，右侧地坪偏暗 4.2，檐下高处局部仍偏亮。 |
| [升空星盘](compare/M6/rise-pair.jpg) | 9.4／8.4 ms | 8.4／8.4 ms | 8.4／8.4 ms | 程序夜空为 53.13，蓝调参考为 96.71。枝梢与参考仍有轮廓和光线差异。 |

Apple M4 Pro、Playwright 专用 Chromium 149、ANGLE Metal，1440×900、DPR 1，各机位预热 30 帧后取 120 个相邻帧间隔。全风强每轮更新近镜天光深度图 151 次，含预热。固定亮度下共享主灯复用深度图。A/B 保持风、波纹、灯光摇曳和雾开启，两轮 P95 在 0.1 ms 的输出精度内相同。两轮全亮截图逐像素一致。[帧时间](compare/M6/frame-times.json) · [复测](compare/M6/frame-times-repeat.json) · [重复截图](compare/M6/repeatability.json) · [固定同位亮度](compare/M6/reference-luma.json)

### 冷启动与复现

沿用 M5 口径，正式构建的场景媒资及 Basis、Draco 解码器为 **24,968,470 字节**，距十进制 25 MB 上限余 **31,530 字节**。场景实现 JS 另计，合计 51,534 字节，比 M5 多 3,605 字节。若将这些 JS 计入，合计为 25,020,004 字节。手机冷启动场景媒资为 5,941,643 字节，四个原手机 GLB 仍为 5,847,756 字节。正式构建通过 649/650 像素分界、低内存与九种资源失败情况下的回退和排盘。[正式构建请求、字节与哈希](compare/M6/resource-audit.json)

在 M6 提交 `81c20f05` 上复现原始测量。

```sh
node scripts/horoscope-scene-capture.mjs --stage M6 --videos --benchmark
npm run build
node scripts/horoscope-scene-smoke.mjs dist docs/horoscope-scene/compare/M6/resource-audit.json
```

## M5 植被

[静止镜头录像](compare/M5/stationary.mp4) · [入庭与升空录像](compare/M5/ascent.mp4) · [同光照枫叶局部](compare/M5/maple-cycles-web.png) · [踏石落叶局部](compare/M5/litter-cycles-web.png)

两段录像各 10 秒、1280×720、30 fps。固定镜头停在升空终点并保持风摆。移动镜头走网页的入庭曲线，在 4.65–7.95 秒完成檐下到星盘的升空。使用真实表单生成星盘，以固定时间步渲染 WebGL 画布。两个文件各解码出 300 帧，均无相邻重复帧。[视频核验](compare/M5/video-check.json)

### 叶缘逐帧检查

对每段的 299 对相邻帧，在相同相机、风相位和遮挡下渲染三份轮廓：网页覆盖率着色、同一组几何和贴图的硬裁切，以及宽高各两倍、连续透明覆盖再缩小的参考。先逐像素扣除参考轮廓，再计算相邻帧的残差变化。只纳入本帧或前一帧参考轮廓有部分覆盖的像素。表中 RMS 量程为 0–255，测量在视频编码前完成。三连图另从交付的 MP4 解码，分别取误差最高帧及其前后帧。

| 镜头 | 硬裁切 RMS | M5 RMS | 降幅 | 解码帧局部 |
| --- | ---: | ---: | ---: | --- |
| 固定机位，有风 | 24.30 | 5.74 | 76.4% | [第 278–280 帧](compare/M5/stationary-edges.png) |
| 入庭与升空，全段 | 57.76 | 23.01 | 60.2% | [第 34–36 帧](compare/M5/ascent-edges.png) |
| 仅升空，第 140–239 帧 | 59.83 | 25.13 | 58.0% | [第 179–181 帧](compare/M5/rise-edges.png) |

固定机位关风后，改变时钟的两张 1920×1080 图逐像素一致。开风后仍测到亚像素变化。相机掠过遮挡物、细枝和高反差树梢时，残余跳变更明显。当前结果支持闪烁减轻，尚有可见差距。[静止逐帧记录](compare/M5/stationary-temporal.json) · [移动逐帧记录](compare/M5/ascent-temporal.json)

### 树冠、风与落叶

- **覆盖率。** 从 1K 源图生成完整 mip 链，用线性预乘颜色和叶片实际覆盖面积滤波。小 mip 过渡到同源的无损覆盖率数据，避免压缩端点吞掉针叶。桌面 4× MSAA 以 `alphaToCoverage` 写入已覆盖样本的深度，再将不足一个样本的余量混合到边缘。GPU 读回五类树冠各 11 级，距各自源图的最大偏差为 0.38 个百分点。落叶图集为 0.18 个百分点。M4 的硬裁切在 1×1 级将枫叶、针叶和灌木裁空，樱叶则铺满。[源图、编码与 M4 阈值对照](compare/M5/mip-coverage.json) · [GPU 逐级读回](compare/M5/gpu-mip-coverage.json)
- **透光。** 在叶片原始一侧重建立体法线，背面翻转完整法线。反侧天光和方向光照亮薄叶，针叶使用较低透射系数。升空相机重置到 M0 蓝调天光时，8,645 个共同红叶像素的 RGB 均值为网页 68.6／33.8／21.8、Cycles 66.6／30.1／14.3。开透射后，正面平均 Y′ 从 25.60 升至 41.16，背面从 36.89 升至 52.30。[透射开关，左关右开](compare/M5/maple-transmission.png)
- **风摆与远杉。** 顶点着色器让枝条随低频风弯曲，叶尖再叠加高频毫米级颤动。总强度由 `createGarden(host,{windStrength})` 和返回对象的 `setWindStrength(value)` 控制。固定相机改变风相位时，树冠层改变 331,336 个像素，枝条层改变 414 个，树干层为零。系统偏好减少动态效果时实测风强为零。桌面 69 个园外杉树位置中，44 个用 A 型，25 个用从秋季母场景单独导出的 B 型。原布局中的 C 型归入 A 型桌面 LOD。每棵沿用原位姿，再按确定性种子微调尺寸、色调和朝向。手机在原杉树模型上使用两种冠形。
- **实体落叶。** 秋季散布的 31,773 条记录全部成为独立实例，地面 31,313、踏石 300、水面 160。31,244 片使用由原图集四边形折成的八三角面叶片。其余 529 个近景实例依照母场景的逐条分配，选用九种卷叶、针束和枝梗原型。石上椭圆叶、锯齿叶与裂叶保留立体轮廓和叶脉。依桌面地形校正支撑高度，其中 43 个落点移到最近可采样地表，最大水平调整 1.6 米。两条石面记录落到实际草地。池岸、木屋和灯光继续使用 M4 场景。近景开关落叶改变 19,012 个像素。叶片贴近石面处仍缺 Cycles 的接触软影。[实例开关](compare/M5/litter-detail.png) · [实例与支撑统计](compare/M5/scatter.json) · [实测记录](compare/M5/foliage-audit.json)

### 三机位与帧间隔

| 1920×1080 网页与参考 | 减少动态效果 P95，首轮／复测 | 全风强 P95，首轮／复测 | 与参考的主要差距 |
| --- | ---: | ---: | --- |
| [鸟居入口](compare/M5/gate-pair.jpg) | 16.7／16.7 ms | 16.8／16.8 ms | 踏石上可见独立落叶，远杉有不同轮廓。右侧树线比参考疏，叶底软影较弱。 |
| [檐下灯笼](compare/M5/eaves-pair.jpg) | 9.1／8.8 ms | 10.1／8.6 ms | 右上针叶保有层次，树冠区域 Y′ 为 47.69，参考 34.85。比 M4 的 37.04 更亮。 |
| [升空星盘](compare/M5/rise-pair.jpg) | 9.1／8.9 ms | 8.8／8.7 ms | 枫叶正背面都有红光。细枝接点和部分叶簇的轮廓仍较硬，终点程序夜空取样为 53.13，蓝调参考为 96.71。 |

Apple M4 Pro、Playwright 专用 Chromium 149、ANGLE Metal、1440×900、DPR 1。沿用 30 帧预热、120 个相邻刷新间隔。全风强另按每个刷新帧更新风、水波和可见倒影。正常停驻时按较低频率重画。入口同时绘制大面积植被、边缘余量和池面倒影，是代价最大的机位。M4 减少动态效果的三机位首轮 P95 为 10.1／8.4／8.4 ms，复测均为 8.4 ms。两轮全亮截图分别相差 55、13、14 个像素，每张共 2,073,600 个像素。[帧时间](compare/M5/frame-times.json) · [复测](compare/M5/repeatability.json)

### 冷启动与复现

M5 仍请求四个桌面 GLB，其中庭园和杉树使用 `m5/` 下的新文件，二者共用一份杉叶颜色、法线及粗糙度纹理。四个桌面模型共 19,940,196 字节，共用杉叶与落叶数据为 618,748 字节。加 M2 光照图、海报、银河、M3 环境与遮罩、M4 地表图及 Basis／Draco 解码器，总计 **24,968,470 字节**，比 M4 少 **30,312 字节**，距十进制 25 MB 上限余 **31,530 字节**。三个场景实现 JS 块另计，未压缩合计增加 12,242 字节。手机首次选择原有模型时不会请求 M5 专用媒资。正式构建验证了共用杉叶、落叶实例、图集和叶脉文件失败后的手机回退与完整排盘。[正式构建字节与哈希](compare/M5/resource-audit.json)

从本机秋季 M0 副本、质量目录和 M1 原始贴图重建。所有编码器与浏览器均使用已有的本地安装。

```sh
astra=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out
derived="$astra/derived/desktop"
work=$(mktemp -d "$derived/m5-build.XXXXXX")
blender=/Applications/Blender.app/Contents/MacOS/Blender
bpython=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/foliage-cedar.py -- "$work" &&
"$bpython" scripts/horoscope-desktop/foliage-textures.py "$derived" "$work" &&
"$bpython" scripts/horoscope-desktop/foliage-pack.py public/horoscope-scene "$work" &&
node scripts/horoscope-desktop/foliage-scatter.mjs "$astra" "$work" &&
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/material-reference.py -- docs/horoscope-scene/compare/M5 --shots litter
```

在正式构建后可运行 `"$bpython" scripts/horoscope-desktop/foliage-inventory.py dist "$work" docs/horoscope-scene/compare/M5` 复算体积和纹理对照。下方“重拍网页”的命令同时生成固定机位、录像与逐帧测量。

## M4 桌面运行时材质

[离线对照页](compare/index.html)保留三个固定机位的 1920×1080 原图。选择 M4 亮灯可查看各材质同坐标的放大图，左为 Cycles，右为网页。另从苔面上方的低机位和池岸各补拍一组 M0 秋季蓝调参考，使用原有镜头偏移、原灯位、64 采样上限与一级细分简化。

| 材质 | 校正与实测 | 仍可辨认的差距 |
| --- | --- | --- |
| [苔面](compare/M4/moss-detail.png) · [低机位](compare/M4/moss-close-detail.png) | 从母场景的漫射颜色和世界位置通道取秋季地表，含入口接缝覆盖层。按真实高度微移顶点，以两步视差修正斜视取样，再叠加苔团高度、纤维法线与凹处遮蔽。限制掠射角镜面反射。入口局部的水平相邻像素平均亮度差从 M3 的 3.36 降到 1.15，参考为 0.77。 | 低机位仍比参考偏亮，裸土斑块的边界、苔团外轮廓和细纤维有差异。 |
| [踏石](compare/M4/stones-detail.png) · [花岗岩](compare/M4/granite-detail.png) | 使用石纹高度及粗糙度区分湿洼与干燥凸面。开启湿润着色后，高湿区平均绝对亮度变化 7.73，低湿区 0.29。 | 入口远看湿光较弱，石组轮廓更硬，踏石上的落叶有缺失。 |
| [鸟居朱漆](compare/M4/lacquer-detail.png) | 朱漆底色上叠加独立的清漆法线、粗糙度与 PMREM 镜面层。开关清漆时，低磨损区 166,266 个像素的平均绝对亮度变化为 2.80，高磨损区 133 个像素为 0.06。 | 近看斑驳分布与参考有差异。固定朱柱测点为 38.88，参考 38.84。 |
| [木构](compare/M4/timber-detail.png) · [屋面](compare/M4/roof-detail.png) | 木纹沿原构件 UV 延伸，端面保留年轮。下部竖板按已有烘焙灯层调整暖光响应。屋面按母场景的桧皮葺构造，沿等高线表达叠层和边缘法线。窗台下由 M3 的 13.85 提到 22.43，参考 22.89。 | 屋面局部亮度由 25.98 提到 42.45，参考 45.94；屋面层边和树叶遮挡比参考锐利。 |
| [和纸灯笼](compare/M4/paper-detail.png) | 以灯芯到纸壳的距离、入射角、视线穿纸厚度和竹骨遮光计算透射亮度。首盏灯的中心／边缘为 237.11／234.43，参考 239.62／238.63；竹骨暗带下凹 15.17，参考 18.54。四灯单独调光与生辰输入复测通过。 | 暗带较浅，纸面边缘衰减略强，灯罩外轮廓仍有棱角。 |
| [入口池面](compare/M4/water-detail.png) · [同机位池岸近景](compare/M4/pond-pair.jpg) | 使用 640×360 半浮点平面反射。池面平坦，镜像相机可取得岸石、树木和主镜头画外的灯。池深依据到真实岸线的距离从 0.055 米过渡至 1.305 米，以光程衰减显出浅岸池底。相机和灯光静止时复用倒影，水波继续移动。 | 水深是按岸线估算的剖面。近岸石底纹理较规则，部分深水偏暗，母场景的游鱼与水草仍未体现在网页中。 |

亮度采用 0–255 的 sRGB Y′。在池岸机位单独关闭镜面后，浅岸池体均值为 77.09，深处为 51.02。打开镜面后有 471,778 个可见水面像素变化，单独开灯改变 47,592 个，固定机位波相位前进 3 秒改变 464,668 个。另将运行时环境强度由 0 提到正常值的 4 倍，入口和檐下的烘焙漫射独立输出均为零像素变化。[材质取样与开关实验](compare/M4/material-response.json) · [逐灯取样](compare/M4/lamp-response.json) · [表单实测](compare/M4/birth-input.json)

低机位还核对了网格本身。在 768×432 的 Cycles 世界位置通道取 299 条前景射线，与解码后的桌面地面三角形求交。按网页顶点着色器的双线性高度采样复算，平均绝对高差由 M3 的 16.12 毫米降到 M4 的 4.53 毫米，P95 由 24.27 降到 10.68 毫米。此项只度量顶点位移形成的几何，像素视差另在画面中检视。[射线坐标、方法和样本](compare/M4/moss-relief.json)

### 三机位与帧间隔

| 固定机位 | M4 首轮 P50 / P95 | M4 复测 P95 | 与 Cycles 的主要差距 |
| --- | ---: | ---: | --- |
| [鸟居入口](compare/M4/gate-pair.jpg) | 8.3 / 10.1 ms | 8.4 ms | 苔地大测点 40.31，参考 40.95。踏石区域仍偏亮，远处树线的空气感较弱。 |
| [檐下灯笼](compare/M4/eaves-pair.jpg) | 8.3 / 8.4 ms | 8.4 ms | 侧墙和窗下木板的暖光接近参考，屋面下缘及右侧树叶偏亮。 |
| [升空星盘](compare/M4/rise-pair.jpg) | 8.3 / 8.4 ms | 8.4 ms | 网页到达程序夜空，天空取样 53.13，M0 的蓝调参考为 96.71。枝叶轮廓仍有阶梯。 |

Apple M4 Pro、隔离 Chromium 149、ANGLE Metal、1440×900、DPR 1，每个机位预热 30 帧，记录 120 个相邻帧间隔。M3 的三个 P95 均为 8.4 ms。补测池岸近景，复用倒影时两轮 P95 为 9.6／8.5 ms，强制每帧重绘倒影为 10.3／8.4 ms。两轮 1920×1080 亮灯截图相差 24、8、0 个像素。[帧间隔](compare/M4/frame-times.json) · [独立复测](compare/M4/repeatability.json) · [沿用 M2 区域的亮度对照](compare/M4/reference-luma.json)

### 冷启动与回退

M3 媒资与解码器的正式构建文件逐个通过 SHA-256 核对。M4 新增一张 384×384 的地表颜色／高度 AVIF，**17,696 字节**。按四个桌面 GLB、M2 光照图及清单、海报、银河、M3 环境图与遮罩、Basis 和 Draco 解码器的相同口径，总计 **24,998,782 字节**，距十进制 25 MB 上限余 **1,218 字节**。另计三个场景实现 JS 块，未压缩体积合计增加 11,367 字节。水面深度纹理和镜面渲染目标均在本机生成。[正式文件清单与体积](compare/M4/resource-audit.json)

正式构建通过九种排盘情形，覆盖 649／650 像素分界、低内存及新地表图加载失败。首次选中手机档时只取原手机 GLB 和共用媒资。桌面入口相机静止时，间隔 420 ms 的波动画面有 39,514 个像素改变；切换减少动态效果后相同测量为零。

### 复现材质输入与近景参考

网页仓库已含编码后的地表图和两个补充机位的 Cycles 原图。需要重建时，在仓库根目录执行下列命令。取样脚本要求新的 EXR 文件名，本机这次使用 `derived/desktop/hoshimi_m4_ground_surface_v002.exr`。

```sh
derived=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out/derived/desktop
blender=/Applications/Blender.app/Contents/MacOS/Blender
bpython=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13
surface="$derived/hoshimi_m4_ground_rebuild.exr"
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/material-albedo.py -- "$surface" &&
"$bpython" scripts/horoscope-desktop/material-field.py "$surface" public/horoscope-scene/moss-field.avif &&
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/material-reference.py -- docs/horoscope-scene/compare/M4
```

## M3 环境光照与远景

4096×2048 的全景取自 M0 秋季蓝调副本。庭园地面中心在 Blender 的 `(0, -14, -0.10665)`，相机垂直高出 1.6 米。渲染白名单包含借景地形（含南侧山脊）和 121 个园外树实例；灯、建筑、园内植被、路面和池塘均已排除。Cycles 启用一级细分简化、最多 64 采样和降噪，写出场景线性 Rec.709、RGB 半浮点 PIZ EXR，共 11,772,993 字节。相机在全景正中朝网页 +X，图像右方朝 +Z。[线性全景原图](compare/M3/shakkei-dusk.exr)

网页加载一张 4K、10 位 AVIF。编码用可逆曲线为暗部多分配色阶，着色器先恢复线性辐亮度。离线解码相对 EXR 的平均通道绝对误差为 0.000138，原图最大值为 0.5532。背景保留清晰源图，以园外四侧树带的近似距离补偿相机平移；近处实景树继续提供遮挡和视差。GPU 把同一张图解码至 1024×512 半浮点纹理，再生成 256 像素立方体面的 PMREM，供 `scene.environment` 使用。反射在庭园使用与 M2 明面标定一致的 5.062 倍增益，升空时降到 30%。清晰背景单独用 AgX 和曝光补偿匹配 M0，庭园材质沿用原来的输出变换。另一张 1024×512 天空可见度图来自同机位透明胶片渲染，控制树枝之间的星点。[全景元数据与交付文件哈希](compare/M3/resource-audit.json)

### 三个机位

| 亮灯网页与 Cycles | 1440×900 帧间隔 P50 / P95 | 与 M0 的实测差距 |
| --- | ---: | --- |
| [鸟居入口](compare/M3/gate-pair.jpg) | 8.3 / 8.4 ms | 远杉与山脊改为蓝调借景，朱漆出现柔和的天空高光。朱漆取样 Y′ 为 36.82，参考 38.84。苔地 41.06，参考 40.95；参考里成片的苔丘起伏仍较明显。踏石区域 50.39，参考 44.57。 |
| [檐下灯笼](compare/M3/eaves-pair.jpg) | 8.3 / 8.4 ms | 灯纸肋纹和木板暖光可辨。侧墙 24.29，参考 22.26；窗台下 13.85，参考 22.89。右侧树叶更亮，轮廓也更硬。 |
| [升空星盘](compare/M3/rise-pair.jpg) | 8.3 / 8.4 ms | 程序星点、银河和星盘随夜幕显现。天空区域 53.13，M2 为 43.46，蓝调参考为 96.71。最终色调更深，近枝叶缘仍有阶梯。 |

测试设备为 Apple M4 Pro、Playwright Chromium 149、ANGLE Metal、DPR 1。截图为 1920×1080；帧间隔沿用 M2 的 30 帧预热和 120 个间隔。M2 三机位 P95 依次为 8.4、8.4、8.5 ms。两轮全亮截图相差 114、13、35 个像素，每张共 2,073,600 像素。[帧时间](compare/M3/frame-times.json) · [同位亮度](compare/M3/reference-luma.json)

### 反射与升空实验

- **烘焙表面。** 仅绘制 M2 接收面，将最终着色输出切到真实漫射累加值。在入口和檐下分别把环境强度从 0 调到正常值的 4 倍，两组各 2,073,600 个像素完全一致。恢复完整材质后，从关闭到启用环境反射，入口可见朱漆区域的平均 Y′ 增加 3.04，最亮变化的前 10% 至少增加 5.65。柱面高光渐变较柔和。踏石平均增加 2.51，前 10% 至少增加 6.37，掠射角有局部湿润光泽；入口远看仍较弱。放大图每行左为关闭、右为启用环境。[朱漆与踏石](compare/M3/surface-reflections.png) · [区域测量](compare/M3/environment-response.json)
- **池面。** 在池边补充机位的 484,537 个可见水面像素中，接入环境后平均 Y′ 增加 18.83。再点亮路灯，19,939 个水面像素改变，最强通道差为 216/255。暖色倒影根据反射方向、灯纸位置和当前灯强度计算，池面仍缺少近岸石组和建筑的完整镜像。池面图自上而下为环境与灯全关、仅开环境、再开路灯。[池面三态](compare/M3/pond.jpg)
- **升空。** 通过实际表单提交触发了 3.36 秒升空。402 次采样内，夜幕权重由 0 单调增至 1，相邻最大变化 0.009。沿同一仰角读取实际天空着色器，相邻帧 RGB 最大通道差为 1/255。五连图取自这次飞行的 0%、25%、50%、75% 和 100% 夜幕权重。[飞行画面](compare/M3/ascent.jpg) · [采样记录](compare/M3/environment-response.json)
- **独立灯层。** 四盏檐灯均通过 0、0.5、1 强度的檐板、窗下木板与地面复测。生辰表单依次点亮前三灯，填写或清空时辰只改变第四灯。[逐灯 A/B](compare/M3/lamp-response.json) · [表单输入记录](compare/M3/birth-input.json)

### 冷启动资源与回退

| 正式构建文件 | 字节 |
| --- | ---: |
| 四个桌面 GLB | 20,589,256 |
| M2 光照图及清单 | 3,274,743 |
| 海报和银河 | 93,887 |
| Basis 和 Draco 的 JS、WASM | 835,738 |
| 新增清晰全景 AVIF | 153,961 |
| 新增天空可见度 PNG | 33,501 |
| **M3 合计** | **24,981,086** |

相同口径的 M2 为 24,793,624 字节。M3 增加 **187,462 字节**，距十进制 25 MB 上限余 **18,914 字节**。这按正式文件字节数统计，包含两个解码器和场景媒资。EXR、对照截图和 GPU 生成的 PMREM 均不产生页面下载。四个手机 GLB 合计 5,847,756 字节。正式构建通过 649/650 像素分界、低内存，以及桌面 GLB、单张光照图、全景或可见度图失败后的排盘。首次选中手机档时，光照图、全景和可见度图的请求数均为零。

### 复现 M3

本机最终 Blender 副本为 `astra-out/derived/desktop/hoshimi_m3_environment_v002.blend`，同目录保留原始 EXR 和透明胶片 EXR。以下命令从已设为秋季的 M0 副本开始，写入新的派生文件名。编码器使用 Blender 自带的 OpenImageIO、NumPy 和仓库已有的 Sharp。

```sh
derived=/Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out/derived/desktop
blender=/Applications/Blender.app/Contents/MacOS/Blender
bpython=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13
name=hoshimi_m3_environment_rebuild
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/hoshimi_m0_blue_hour_v001.blend" --python-exit-code 1 -P scripts/horoscope-desktop/panorama.py -- --name "$name" &&
caffeinate -i -s "$blender" -b --disable-autoexec "$derived/$name.blend" --python-exit-code 1 -P scripts/horoscope-desktop/panorama-mask.py &&
"$bpython" scripts/horoscope-desktop/encode-panorama.py "$derived/$name.exr" public/horoscope-scene
```

## M2 桌面烘焙光照

鸟居、地面、寺务所、石组和围栏使用独立 UV1。以镜头路线水平五米内的三角面为近景，从最终 Draco 文件解码位置和 UV，按每个三角面最受压缩的切线方向实测。171,898 个近景三角面覆盖 1,047.41 平方米，最低 **65.00 纹素/米**，中位 86.23。十张 2048² 图集的 UV 三角形两两无面积重叠，每个岛保留五像素边距。[几何、顶点 AO 和文件哈希](compare/M2/lighting-audit.json)

Cycles 使用 M0 的蓝调世界、四盏檐灯、八盏路灯与室内面光源。每页分别烘天光、固定灯组、四盏独立檐灯的漫射直接光与间接光，各 256 采样，线性半浮点 EXR 经 Open Image Denoise RT 降噪。网页以对数编码的 KTX2 存储，天空和固定灯组各保留 RGB，四盏同色檐灯各占一个独立通道。按统一暖光色还原檐灯相对完整 RGB 烘焙的累计绝对误差为 3.5%–4.2%。顶点 AO 单独存入 `_M2AO`，苔地保留原有秋色。四盏短程点光只补照附近的灯纸、横梁等小件，静态接收面直接读取烘焙值。

四个桌面 GLB 为 **20,589,256 字节**，30 张光照图及清单共 **3,274,743 字节**。加海报与银河图的桌面场景合计 **23,957,886 字节**。再计正式构建中 Basis 与 Draco 的两对 JS/WASM 解码文件，共 **24,793,624 字节**。手机四个 GLB 保持 5,847,756 字节。

| 机位 | 1440×900 帧间隔 P50 / P95 | 与 M0 同机位的差距 |
| --- | ---: | --- |
| [鸟居入口](compare/M2/gate-200.png) | 8.3 / 8.4 ms | 亮灯苔地亮度 38.30，参考 40.95。朱漆局部接近，石组仍略亮，苔毯缺少参考中的大片起伏。 |
| [檐下灯笼](compare/M2/eaves-200.png) | 8.3 / 8.4 ms | 额板和灯纸肋纹可辨。亮灯侧墙木板 23.04，参考 22.26。窗台下方 13.50，参考 22.89。 |
| [升空星盘](compare/M2/rise-200.png) | 8.3 / 8.5 ms | 参考保留蓝调天幕，网页显示夜空和星盘。天空取样 43.46，参考 96.71，叶缘仍有阶梯。 |

亮度为同一矩形内 8 位 sRGB 的平均 Y′，量程 0–255。平台为 Apple M4 Pro、隔离 Chromium 149、ANGLE Metal，DPR 1。每个机位预热 30 帧后记录 120 个间隔。两轮 1920×1080 全亮截图逐像素比较，入口、檐下、升空分别有 97、7、30 个像素不同，最大通道差为 11、13、5。当前天空、叶片轮廓和苔面材质仍是后续阶段的画质差距。[亮灭取样](compare/M2/reference-luma.json) · [帧时间](compare/M2/frame-times.json)

### 四盏檐灯

其余光源全灭时，每盏灯分别取 0、0.5、1。下表为全亮相对熄灭的平均 Y′ 增量。所有区域均测到中间亮度，增量达到一个亮度单位的像素在三个测点上全部单调。另将运行时平行光强度从 0 调至 8，只绘制已烘焙接收面，两帧之间发生变化的像素为零。[逐灯测量与区域坐标](compare/M2/lamp-response.json)

| 单独点亮 | 檐口与横梁 | 窗下木板 | 灯下地面 |
| --- | ---: | ---: | ---: |
| [年](compare/M2/eaves-lamp1-web.png) | 9.69 | 0.36 | 1.60 |
| [月](compare/M2/eaves-lamp2-web.png) | 11.68 | 0.37 | 2.22 |
| [日](compare/M2/eaves-lamp3-web.png) | 12.27 | 0.34 | 2.38 |
| [时](compare/M2/eaves-lamp4-web.png) | 11.00 | 0.38 | 2.09 |

实际生辰表单确认完整日期后，年月日三灯错峰渐亮。选择和清空时辰分别渐入和渐出第四盏灯，前三盏保持稳定。额板后的窄缝曾露出后方树冠，桌面在原板面后 17 毫米补了仅对相机可见的暗木衬面，窗洞保持开放。射线与同机位放大图均复查了这处漏景。木构暖光和花岗岩亮度按 M0 同位局部校准。[生辰输入记录](compare/M2/birth-input.json) · [板缝放大，左为修正前、右为修正后](compare/M2/board-seam.png)

### 重建与本地试玩

```sh
scripts/horoscope-desktop/export-desktop.sh /Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out --from-m1
```

本机 `astra-out/derived/desktop/hoshimi_m2_lightmaps_v003.blend` 是最终烘焙场景。线性 EXR、降噪 EXR 和交付资源保存在同目录的 `m2-final/`，其中 `packed/` 可直接对应网页资源目录。上面的命令复用 M1 秋季原始网格与贴图，从独立新目录完整重烘。省略 `--from-m1` 会先从只读母场景执行季节脚本并重建这批输入。几何封装使用本机已有的 Draco 1.5.7；M1 的 KTX2 法线只重新压缩 Zstandard 存储，每级解压后的 UASTC 块逐字节一致。

正式构建可用 `npm run build` 和 `npm run preview` 打开 `/zh/horoscope.html?fx=scene`。运行 `node scripts/horoscope-scene-smoke.mjs dist` 可重测 649 和 650 像素分界、低内存、桌面 GLB 失败、单张光照图失败及离线对照页。六种场景均已在正式构建完成排盘，手机档未请求光照图。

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
scripts/horoscope-desktop/export-desktop.sh /Users/feida/Developer/hoshimi-shakkei-v005-recovery/astra-out --m1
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
baseline=$(mktemp -d) && node scripts/horoscope-scene-capture.mjs --stage M6.3 --output "$baseline" && node scripts/horoscope-scene-capture.mjs --stage M6.3 --compare-to "$baseline" --benchmark
```

截图为 1920×1080、DPR 1。调试接口仅在 Vite 的 `scene-capture` 开发模式且主机为回环地址时启用。测试生辰为 1995 年 1 月 1 日午时，北纬 31.23°、东经 121.47°。升空使用页面表单的实际提交和排盘结果。截图等候场景、机位、字体与浏览器绘制就绪。

`--compare-to` 按解码后的 RGB 像素统计差异，通道误差取值 0–255。`--benchmark` 另在 1440×900、DPR 1 下逐帧重画当前机位，预热 30 帧后记录 120 个相邻动画帧的间隔，写入该阶段的 `frame-times.json`。这项测量包含桌面刷新调度和 WebGL 绘制，范围限于三个固定机位。

复现历史 M0 网页使用提交 `9f0add0c`，M1 使用 `f7912925`，M2 使用 `101bb9bb`，M3 使用 `6b7e20e8`，M4 使用 `32e7b217`。M5 使用 `71d8d4b9`，M6 使用 `81c20f05`，M6.1 使用 `69936009`，M6.2 使用 `46a7c809`。当前阶段可用 `--stage M6.3`，截图与三张 3840×1080 左右并排的审阅 JPG 落在独立的阶段目录。脚本把已有三张网页图的阶段登记到对照页。左栏始终读取 M0 的 Cycles 参考图。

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
