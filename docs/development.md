# 开发与验证

## 项目结构

- `app/src/main/java/cn/xingjian/local/`：Android 生命周期、本机存储、受限的 WebView 接口、地图、查价、端侧识别、通知及平台跳转。
- `app/src/main/assets/`：行程、比价、账本等界面与业务逻辑。由本机 WebView 加载，不需要 Web 服务器。直接在桌面浏览器打开 HTML 不能代替 Android 原生接口。
- `tools/glass/`：液态玻璃组件、Lucide 图标和本地构建入口。修改后运行 `npm ci` 和 `npm run build`，同时提交源码和生成的资源。支持 WebGL 以及不依赖 WebGL 的回退路径。
- `tests/`：前端单元测试、移动视口交互测试、Java 端数据解析和权限边界检查。测试资料仅用于断言，生产 APK 不打包测试目录。

## 编译与测试

Android SDK 36、Build Tools 36.0.0；使用仓库中的 Gradle Wrapper。构建时可使用 Android Studio 自带的 JBR。本次发布环境为 Windows、PowerShell 7、JBR 25、Node.js 26，Java 编译目标为 17。请使用自己的 SDK 安装路径。

```powershell
.\gradlew.bat :app:assembleDebug :app:lintRelease
```

使用独立目录给测试安装 Playwright，保持仓库根目录整洁。以下命令在仓库根目录执行：

```powershell
npm install --prefix .work/qa --no-save playwright-core@1.58.1
node .work/qa/node_modules/playwright-core/cli.js install chromium --only-shell
$env:PLAYWRIGHT_CORE = (Resolve-Path .work/qa/node_modules/playwright-core).Path
node --test "tests/*.cjs"
```

移动视口测试通过本地文件响应 WebView 资源请求，使用隔离存储和测试版设备接口。不要把测试结果当成真机授权、真实交易或在线库存的保证。

Java 断言需先构建应用填充 Gradle 缓存，在 Windows 下指定本机 JDK、Android SDK 和 Android Studio 的路径（含 `plugins\design-tools\lib\layoutlib.jar`）：

```powershell
.\tests\run-native.ps1 -Jdk $env:JAVA_HOME -Sdk $env:ANDROID_HOME -Studio $env:ANDROID_STUDIO_HOME
```

默认不执行网络报价测试。查价依赖可用库存和授权范围，MiMo 语音转写、对话和图片上传、第三方登录和结算均不是普通回归测试的前提。

## 城市邮册的数据边界

- `passport.js` 负责校验、城市分组、回忆与合并；`postbook.js` 管理视图、编辑草稿、照片回调、按键与返回栈；`postage.js` 用本机 Canvas 生成带齿孔、邮戳和日期的插画或照片邮票，保存时输出 1200 × 1392 的透明 PNG。
- 旧 `xingjian-2` 备份不必迁移。可选的 `passport` 兼容旧记忆；新增可选的 `automatic` 和 `anchor`（手选经纬度的十分之一度整数）。自动记录使用本次用户开启后的停留证据；已确认的接续交通只能否决到访，不能触发盖章。JSON 不携带图像和本机文件引用。邮册与行程分开存放，移除关联行程不会抹去记忆。
- `PostPhotos.java` 负责应用私有的主图和缩略图，使用受限的本机 WebView 图片路由。选图和导入通过暂存任务隔离，确认写入后才保留被引用的图片。ZIP 只识别首项 `journeys.json` 及其明确引用的 `photos/<id>.jpg`；先验证大小、文件名和引用，逐张重新编码，再分配新的 ID。导入不会把归档文件名当作文件系统路径。
- 测试入口为 `tests/passport.test.cjs` 和 `tests/ui.cjs` 的「邮册」「精简操作」用例。发布前另用隔离的安卓设备验证旧版本覆盖、系统文件选择器、图片保存、应用重启和 ZIP 恢复。

## 6.2 足迹与纪念册

- `VisitService` 只从前台明确开启，`VisitAtlas` 做离线归属与枢纽过滤，`VisitEvidence` 仅持有当前候选。`Passport.receive` 验证、去重、排除中转并匹配唯一行程，日记写入成功后才确认回执。`travelmap.js` 绘图与处理手势，`footprints.js` 管理界面，`souvenir.js` 与 `AlbumExport` / `AlbumPdf` 生成 PDF。
- [离线数据、实现边界及重建步骤](footprints.md)。常规构建无需 Python 或自行下载地图。新增测试：`tests/footprints.test.cjs`、`tests/ui.cjs` 中的「足迹」「纪念册」、`VisitAtlasTest`、`VisitEvidenceTest`、`AlbumPdfTest`，均已接入上方回归命令。
- 发布前使用隔离的 Android 设备：从上一版覆盖安装；拒绝权限时不能开始服务；测试枢纽、快速移动、普通停留、切后台、停止、回到前台以及重新打开不重复盖章；核验 PDF 在文件选择器取消、成功保存及重新打开。模拟器输入仅用于检查行为，不能证明真机在所有城市、省电模式或地下交通场景的准确率。

## 6.3 相册整理和本机画面识别

- `AlbumController.java` 管理一次用户授权、可取消的前台任务与明信片分享。`AlbumSource.java` 仅读取已授权的媒体；`AlbumEngine.java` 安排元数据预读、图像解码、去重、识别和暂存。`AlbumIndex.java` 是可删除的 SQLite 索引，没有照片路径。
- `AlbumRules.java` 负责相机日期校验和按城市分组的滑动时间窗，`FramePrint.java` 用四段指纹和小图复核近重复。`SceneReader.java` 读取 APK 内随包提供的量化模型。模型出错仍可按 EXIF 整理，不转发网络。
- `reel.js` 对照到访、换乘和当前行程，合并、回滚并按主题检索。`lens.js` 提供权限、核对及结果页；`postshare.js` 仅向系统分享面板传递预览过的一张 JPEG。相册权限与实时定位服务分开。
- 运行 `node --test tests/reel.test.cjs tests/passport.test.cjs`，以及本页的 UI 测试和 `tests/run-native.ps1`。用 [受控样本和 Android 复现实验](album.md#复现实验) 检验跨日、部分授权、断网、重复整理、撤回和隐私。运行中的应用不读取仓库的测试目录。

## 6.4 · 助手语音输入

[操作与隐私说明](guide.md#用语音问行笺助手) · [小米语音接口](https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/audio/Speech-Recognition)

- **手势。** `assistant.js` 渲染键盘和语音入口。`voice.js` 用 Pointer Events 捕获同一根手指的移动及松开，兼容键盘触发与无障碍点击。按下的目标不是语音按钮时，不接受导航切页后落到话筒上的兼容点击。抬手以最后的位置为准。轻点进入只听写模式，另一次点击才完成听写。
- **采集。** `MainActivity` 把前台状态、原生触摸和权限结果交给 `VoiceInput`。Android `AudioRecord` 只在前台使用，优先 16 kHz，设备不支持时再尝试 48 / 44.1 kHz。每次读取约 20 ms，按 RMS 更新波形。手势被取消、窗口失焦、按返回或发生中断时，作废录音和未消费的提问。麦克风权限弹窗返回后不自行重启。
- **封包。** `VoiceClip` 限制 60 秒单声道 16 bit PCM。少于 400 ms 或有效音量不足的片段在手机上拦截。最坏情况下 WAV 为 5,760,044 字节，Base64 为 7,680,060 字节。Base64 分块写入固定长度 HTTPS 请求，音频不经过 WebView，不生成录音文件。音量阈值只能过滤静音和短促噪声，不能判别人声。
- **转写和提问是两次独立调用。** `SecureMiMo` 复用原来的 Android Keystore 保护机制。`mimo-v2.5-asr` 只接收音频，语言自动识别。对话使用已选的 `mimo-v2.6-flash` 或 `mimo-v2.6-pro`。应用不提供中转服务器，测试地址、个人密钥及响应样例不写入发行包。
- **防止重复发问。** 网络转写可能比 WebView 的用户激活时间更长。`VoiceTurn` 只在符合条件的原生长按松开后，用松手时的上下文和原生收到的转写结果组装问题。回调发出后最多保留 5 秒，一次消费。页面只传回本次编号，不能在这个入口另写提问。会话、行程、偏好等变化会使结果失效或转为草稿。停止等待可以放弃迟到的结果，不能撤回已发送的数据。

### 6.4.0 发布检查

- `node --test --test-concurrency=2 "tests/*.cjs"`：247 项通过。覆盖轻点、左右滑、改变方向、返回、失焦、重复和乱序回调、草稿续写、窄屏与横屏大字。
- `tests/run-native.ps1`：14 组 JVM 检查、70,964 条断言。其中 280 条来自 `VoiceClipTest`，检验 WAV 头、PCM 样本、长度与填充、转写接口、错误状态、取消和一次性提问。测试在独立 JVM 中用内存连接检查实际请求格式，不使用个人密钥。
- Android 15（API 35）隔离模拟器：从签名版 6.3.1 覆盖到 6.4.0，原有测试配置和 Pro 选择保留。核对了拒绝与允许麦克风、不会自动开始、进入助手不会误录、滑动提示、静音拦截、60 秒停止及返回。另用**无联网权限的独立测试包**校验 WebView 与原生衔接：转写延迟 6.5 秒仍只提问一次，左滑无请求，右滑和轻点只返回文本，停止等待后不发问，鉴权失败有提示。
- 发行包不含联调替身。以上检查不包含小米真实账号扣费、实际人声识别率、各厂商系统麦克风策略或蓝牙音频路径验证。若自测线上服务，请使用本人密钥和无敏感信息的短句，先测试右滑转文字，再测试松手直接提问；两类调用都可能计费。
- Android Debug、Release 构建成功；`:app:lintRelease` 为 0 错误、10 项既有警告。正式发布前核对包名、版本号、签名、对齐及公开包内的资源清单。

## 6.3.1 发布检查

- `node --test --test-concurrency=3 "tests/*.cjs"`：240 项通过，0 项跳过，覆盖行程、订单、账本、足迹、拍摄日期检索、照片选择、主题制卡与窄屏翻页等。
- `tests/run-native.ps1`：13 组主机 JVM 离线检查通过，合计 70,684 条断言。这里包括大量自动生成的边界和对照用例，不等于 70,684 个真实用户或地点。
- Android Debug、Release 编译及 `:app:lintRelease` 完成。Lint 为 0 个错误、10 个警告，主要涉及目标版本、依赖版本、原有 WebView 配置、兼容性及无障碍提示。测试结果不等于所有真机兼容。
- [公开相机原片复核](album.md#公开原片复核)覆盖 6.3.0 到 6.3.1 的铁路过滤缓存更新、去重、短间隔照片、按城市和拍摄日复核。可另查看 Android 15 模拟器飞行模式的[受控实验与计时](album.md#复现实验)。线下试用可以按[试用清单](field-test.md)进行，两种数据分开记录。

## 第三方说明

- Google LiteRT Android 和 EfficientNet-Lite0 INT8 画面分类模型：Apache-2.0。见 [scene-notices.txt](../app/src/main/assets/scene-notices.txt)、[模型与校验值](album.md#画面识别)。

- 离线足迹地图：Natural Earth、GeoNames、OurAirports、chinese-railway-gtfs 和 © OpenStreetMap contributors。[许可、来源和派生数据说明](footprints.md#数据来源与许可)。

- [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs/layout) 的引入文件见 [vendor/LICENSE](../tools/glass/vendor/LICENSE)。React、UI SDK、图标等许可文本汇总于 [glass-notices.txt](../app/src/main/assets/glass-notices.txt)。
- [Lucide](https://github.com/lucide-icons/lucide) 的图形由本地构建脚本按名称选取。保留原项目的许可及作者声明。
- Noto Serif SC、霞鹜文楷和朱雀仿宋使用重命名后的本地 WOFF2 子集，见 [font-notices.txt](../app/src/main/assets/font-notices.txt)。如需重新生成，参照 [build-fonts.py](../tools/build-fonts.py) 的输入说明及原字体许可。构建 APK 无需重新下载字体。
- AndroidX、ML Kit、Jsoup 和 OkHttp 等依赖及版本见 [app/build.gradle](../app/build.gradle)。外部地图、AI 和出行平台由各服务方独立运营，需遵守各自的服务条件。
