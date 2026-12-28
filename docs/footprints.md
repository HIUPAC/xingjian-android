# 旅行足迹的本地实现与数据

[手机操作、隐私和纠正方式](guide.md#旅行足迹) · [构建与测试](development.md)

日常运行不需要地图密钥、云端地理编码、账号或自建服务器。行笺的在线地点搜索、导航、天气和查价仍是独立的可选功能。实时到访服务不读取相册。自 `6.3.0` 起，只有主动点击[从相册找回足迹](album.md)并另行授权，才会在本机读取原图的时间和位置。

## 从一次授权到城市邮票

1. 在前台点「同意并开启」后依次检查精确定位、系统定位开关及通知可见性。`VisitService` 是不可导出的 `location` 类型前台服务，不申请 `ACCESS_BACKGROUND_LOCATION`。不从开机广播、定时任务、导入文件或系统地图权限自动启动。采用 `START_NOT_STICKY`。持续时间使用单调时钟，24 小时、7 天或直到停止；通知不含城市名和坐标。
2. 约每 3 分钟向可用的系统定位源请求位置，实际频率取决于设备。忽略开始前的读数、模拟来源、超过 60 秒的旧值和水平误差超过 100 米的读数。轨迹不写文件。`VisitAtlas` 先排除已知机场、铁路车站等区域，再查地名点位；位置模糊或过远就不选城市。
3. `VisitEvidence` 使用系统定位的单调时间戳，正常样本间隔至少 90 秒；间隔超过 12 分钟、跨城、进入枢纽、报告速度超过 4.2 米/秒、明显跳点或连续两点推算移动过快时，重新观察。至少 6 次有效定位，其中至少 3 次在 125 米范围内跨越 9 分钟；扣除定位误差后，离起点 180 米以上的低速活动证据持续至少 3 分钟，且总观察满 45 分钟，或在没有这类活动证据的情况下总观察满 120 分钟。若离起点超过 1.25 公里、仍在单向前行且最近 18 分钟没有明确停留，会继续等待，避免把短暂停车后缓慢穿城算作游玩。计时器不能单独生成邮票。跨午夜按开始观察时的手机当地日期。
4. 满足条件只将城市、日期和随机回执 ID 暂存到本机私有区。`Passport.receive` 在前台按回执及已有城市去重，参考同一行程、时间和进出地明确、有效且 6 小时内接续去第三地的交通订单排除换乘。订单不能作为盖章依据。仅一条行程与城市、日期吻合时才关联。合入邮册写盘成功后按 ID 确认，失败时可重试。已有城市保留原照片与手记，不用新建空白记忆覆盖。若在写日记或选照片，先保留当前编辑界面。
5. 足迹地图只取邮册的城市代表点或用户手选标注，未收录的地名不猜位置。可以点城市或聚合标记，查看同一座城市的所有记忆。手选位置保留到 0.1°，随备份导出；不是手机采样点。
6. `souvenir.js` 在本机分页、绘制地图、排版文字和照片。系统文件选择器只向原生端返回单次目标 URI。`AlbumExport` 逐页校验任务编号、页序、JPEG 尺寸；`AlbumPdf` 写入私有临时文件，完整生成后再复制到用户指定位置。取消或失败时系统文件提供方仍可能留下空文件。每册最多 120 张内页加封面，每页 1240 × 1754 像素。PDF 为未加密的图片版，非可导入备份。

## 覆盖和取舍

`6.3.0` 沿用的索引包含 6,556 个显示中心、555,908 个居民点网格、17,338 条机场及其他交通点位记录，以及独立的 5,284 条铁路站点坐标。数字是索引项数，可能存在重叠，不等于实测覆盖率。物理底图不含行政界线；参考地名和示意位置不用于精确定位、导航或行政区认定。

- 地名来源是已知居民点而非行政边界。内地使用现有城市代码与居民点的对应关系；部分其他城市按同一行政区域归并区名（如东京特别区、纽约五区），许多海外城市只覆盖中心附近。0.02° 格内若出现多个归属就舍去。最近点过远（内地 6.5 公里、其余 3.4 公里）或与第二个城市距离差不足约 1.45 公里加定位误差时不判定。城市边缘、同名城市或未收录地点可能漏记或错记。
- 机场按类型取 1.6 至 4.5 公里，独立铁路点位取 900 米，其他接驳点按类型取 350 至 750 米，另加定位误差。实时定位继续过滤这些范围内的停留。6.3.1 在[回溯相册](album.md#车站隔壁是景点怎么办)时，会把独立铁路站点 550–900 米的外围（另加误差）单列待核对，而不是直接舍弃。站点可能过期或缺漏；长途堵车、在枢纽外住宿或中转无法保证排除。可从「旅行足迹」补记，或在对应记忆里更改、删除。
- 关闭系统定位或权限、设备休眠限制、进程被终止等可能让观察重置或停止。服务停止时内存里的候选丢弃，已完成的回执与邮册不因此删除。没有绕过用户控制的隐式保活机制。

## 数据来源与许可

以下均为公共地理数据，不包含用户位置。数据许可独立于本仓库自有代码。输出位于 [assets](../app/src/main/assets/)。

| 来源、作者 | 版本输入（保存为左侧文件名） | 处理与许可 |
| --- | --- | --- |
| Natural Earth | [land.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson) · [lakes.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson) · [rivers.geojson](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_rivers_lake_centerlines.geojson) | [Public domain](https://www.naturalearthdata.com/about/terms-of-use/)。1:50m 陆地、湖泊、河流，抽取物理要素，坐标量化与去重，输出 `trailearth.js`。 |
| [GeoNames](https://www.geonames.org/) | [CN.zip](https://download.geonames.org/export/dump/CN.zip) · [cities.zip](https://download.geonames.org/export/dump/cities15000.zip) · [allCountries.zip](https://download.geonames.org/export/dump/allCountries.zip) | [导出说明](https://download.geonames.org/export/dump/readme.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。筛选和归并别名与居民点、交通站点，生成 `trailcities.js`、`visit.idx` 和 `transfer.idx` 的地名及地面交通部分。 |
| OurAirports | [air.csv](https://davidmegginson.github.io/ourairports-data/airports.csv) | [Public domain](https://ourairports.com/data/)。筛选主要机场或有定期航班的机场，坐标和分类半径合入 `transfer.idx`。 |
| [wensimehrp/chinese-railway-gtfs](https://github.com/wensimehrp/chinese-railway-gtfs) · © OpenStreetMap contributors | [rail.csv（输入：coordinates.csv）](https://raw.githubusercontent.com/wensimehrp/chinese-railway-gtfs/a926b750f17d23df2041c06a9be0c52a00d559eb/coordinates.csv) | 上游项目 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，站点数据见 [OSM 版权与署名](https://www.openstreetmap.org/copyright)。筛选坐标、去重、舍入到 5 位小数并排序；独立派生数据库 [rail.csv（输出）](../app/src/main/assets/rail.csv) 按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。 |

## 重建离线资源

构建 APK 直接使用仓库已包含的资源，无需重新生成。维护数据时，按上表将 8 个源文件放到仓库外的同一目录（ZIP 不解压，不要将铁路输入文件和输出文件混用）。在项目根目录用 Python 3.10 或更高版本运行：

```sh
python tools/build-footprints.py /path/to/atlas-inputs
node --test tests/footprints.test.cjs
```

然后运行 [原生回归](development.md)，核对城市与枢纽样本。脚本只使用标准库，本身不下载文件。上游会更新，以下是本次输入的 SHA-256，不同快照生成的索引与边界测试可能不同。

```text
115a32cefaf35dbd15b2820aa994e779c154f19272b15593c627f783ffaac8d3  air.csv
2e7e6df7262818b71e80aa894d127f5a42d4d963fc48151633e5c7a90cdc1763  allCountries.zip
aa4ba63dc64edebc19eba592b034388c89943e19da89a027d6156f4d4ad4b64c  CN.zip
6c43e3d549b3a91ade2b244a915c6c5d8bd86dff05a5479811ec40e480b7544e  cities.zip
e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b  land.geojson
d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52  lakes.geojson
f286e0ce978fde999ca2d7a78c764be08542e19b63cded52b05c12d5173ccc51  rivers.geojson
91428bec8b3e5cfdadc9bf42c767e89eacfdaa2c33878b5c903ac2581a9a3f8a  rail.csv
```
