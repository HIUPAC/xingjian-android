# 行笺 · Android

把想去的地方排进日历，把车票、住宿和门票放回对应的那一天。行笺面向周末出游与短途旅行，**行程和账本保存在手机上，无需部署服务器**。

**[下载行笺 6.0.0 · Android APK](https://github.com/HIUPAC/xingjian-android/releases/download/v6.0.0/Xingjian-6.0.0.apk)**　·　[版本说明与校验文件](https://github.com/HIUPAC/xingjian-android/releases/tag/v6.0.0)　·　[使用与隐私](docs/guide.md)　·　[从源码构建](#从源码构建)

<p>
  <img src="docs/screens/start.png" width="31%" alt="行程首页：新建行程、出行比价与周末计划">
  <img src="docs/screens/day.png" width="31%" alt="行程日历：按天安排地点、交通与提醒">
  <img src="docs/screens/bill.png" width="31%" alt="旅行账本：拍照、选图、文件、文字和单张 AI 识图">
</p>

*以上为本地界面预览。预览用的行程不随应用安装。*

## 第一次使用

1. 手机安装 **Releases** 中的 `Xingjian-6.0.0.apk`，不是 GitHub 自动生成的源码压缩包。系统要求 Android 8.0（API 26）或以上，建议更新 Android System WebView。
2. 点 **新建行程**，选城市、日期与天数。可以直接手填，也可以在行程里点 **导入攻略** 或 **识别订单**。不用账号也能管理本地行程、清单和账本。
3. 需要地图、天气或 AI 时，再到 **我的 → 设置与备份** 配置自己的高德 Web 服务 Key 或小米 MiMo API Key。途牛查价在手机浏览器完成授权，按实际授予的品类使用。

公开版不附带开发者的服务密钥。地图、在线查价、攻略网页与云端 AI 需要网络，第三方可能要求登录、限制配额或收费。**不代订、不退订、不接收支付密码**；最终预订和支付由用户在对应平台完成。

## 主要功能

| 模块 | 能做什么 |
| --- | --- |
| 行程与周末计划 | 归集文字、攻略和截图，按天整理地点，比较同行人的时间与预算，处理临时变化。 |
| 出行比价 | 查询火车席别、航班含税价、指定日期的酒店房型和具体门票；核对人数和整段费用，再比较方案。 |
| 地图与提醒 | 高德地点搜索、路线和天气；按需使用位置，支持打开高德导航、滴滴及铁路 12306。出发、预约与天气变化可开启提醒。 |
| 订单与账本 | 从订单、支付宝和微信账单、发票与车票提取信息。支持图片、PDF、CSV、XLSX、手工账单和同行分账，核对后保存。 |
| AI 助手 | 可选的行程规划、预算比较与调整建议；单张账单图片在预览和确认后才发给 MiMo。 |

报价取决于平台当时返回的库存和条件。**不是所有平台都能把日期、人数或规格自动填到预订页**。不支持时，行笺保留所选条件供核对，不把“定位到房型”视为“已选定房型”。[查看价格和数据规则](docs/guide.md#查价和预订)

## 从源码构建

使用 Android Studio 打开仓库根目录，安装 Android SDK 36、Build Tools 36.0.0 和兼容的 JDK（本项目使用 Java 17 语言级别）。仓库包含 Gradle Wrapper 与本地界面资源，首次下载依赖需联网。

```sh
git clone https://github.com/HIUPAC/xingjian-android.git
cd xingjian-android
./gradlew :app:assembleDebug
```

在 Windows PowerShell 中执行 `.\gradlew.bat :app:assembleDebug`。调试包位于 `app/build/outputs/apk/debug/`。自行签名的构建不能直接覆盖不同签名的已装版本，请先备份本机行程。

- **发布构建**：使用 Android Studio 的签名 APK 向导；Windows 下也可在设置好 `JAVA_HOME`、`ANDROID_HOME` 后运行 `.\build-android.ps1`。后者使用 Windows 当前用户的本地签名配置，输出到 `dist/`，请妥善保管自己的签名文件，勿提交。
- **普通构建不需要 Node.js**。仅修改玻璃组件或图标时，在 `tools/glass` 运行 `npm ci` 和 `npm run build`，再回到仓库根目录构建 APK。
- **测试**：见 [开发与验证](docs/development.md)。Android 代码位于 [app/src/main/java](app/src/main/java/cn/xingjian/local)，本机界面和业务逻辑在 [app/src/main/assets](app/src/main/assets)。

## 项目说明

仅包含 Android 客户端。本仓库公开提供源码，未为项目自有部分另行指定开源许可证。第三方组件、字体与图标保留各自的许可和声明，见 [第三方说明](docs/development.md#第三方说明)。提交反馈前，请移除订单号、证件、联系方式、精确位置、二维码和密钥。
