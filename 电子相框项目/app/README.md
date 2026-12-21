# 本地电子相框管理应用

React＋TypeScript 管理界面，Node.js＋Express 本地服务，Sharp 图片校验与缩略图。默认以独立模式运行；配置后可作为 picframe3 的选中播放与导入管理扩展。

## 已实现

- 相册创建、照片搜索、缩略图网格和本地空间显示。
- JPEG、PNG、WebP、GIF 批量上传；扩展名与真实解码双重检查，单张默认最大 20MB、单批最多 200 张。
- 临时文件校验后原子入库，随机存储名防止覆盖原图，自动生成应用 EXIF 方向的缩略图。
- 单张展示并保持；多选播放；顺序／随机；5、10、30、60 秒间隔；完整适应／填充。
- 播放、暂停、上一张、下一张，播放状态由服务端统一计时，多个页面通过 SSE 同步；重启后保留选集并从当前照片恢复播放。
- 独立全屏展示页，支持键盘方向键、空格和 F 全屏。
- 回收站、恢复、确认后永久删除；picframe3 模式下同步重新索引。
- U 盘／目录非破坏式复制导入命令。
- picframe3 的暂停、路径跳转、显示方式及重新扫描适配层。
- 可选 Basic Auth、可选 Linux 安全关机接口、systemd 服务模板和三按键 GPIO 桥接脚本。

## 立即运行

要求 Node.js 20 或更高版本。

```bash
npm install
npm run dev
```

打开：

- 管理页：`http://localhost:7100/`
- 全屏展示：`http://localhost:7100/display`

同一局域网内的手机可访问 `http://<电脑或树莓派IP>:7100/`。服务默认监听 `0.0.0.0`，只应在可信局域网使用，不做路由器端口映射。

首次运行会把上级 `素材/测试相册` 中的 10 张原创测试图复制到 `data/photos/测试相册`。原素材不变；设置 `SEED_SAMPLES=0` 可关闭自动示例导入。

### 生产运行

```bash
npm run build
npm start
```

`npm run dev -- --host 127.0.0.1 --port 7200` 可覆盖监听地址和端口；`--port=7200` 形式也支持。

## 配置

复制 `.env.example` 为 `.env`，按需修改。所有项都有默认值，独立模式无需配置。

| 变量 | 默认 | 说明 |
|---|---|---|
| `PICFRAME_URL` | 空 | 例如 `http://127.0.0.1:9000`；为空时为独立模式 |
| `PICFRAME_USER`／`PICFRAME_PASSWORD` | 空 | picframe3 HTTP Basic Auth，如上游启用则填写 |
| `APP_USER`／`APP_PASSWORD` | 空 | 本应用可选 Basic Auth，建议两个同时设置 |
| `DATA_DIR` | `app/data` | 数据库、回收站、缩略图和临时目录 |
| `PHOTO_STORAGE_DIR` | `data/photos` | 原图目录；picframe3 模式必须指向上游可索引且路径一致的目录 |
| `PORT`／`HOST` | `7100`／`0.0.0.0` | 监听地址 |
| `MAX_UPLOAD_MB` | `20` | 单张上传上限 |
| `SEED_SAMPLES` | `1` | 首次空库是否导入测试相册 |
| `ALLOW_SHUTDOWN` | `false` | 仅在 Linux 上允许关机 API；还需系统权限，默认关闭 |

密码只写入本机 `.env`，该文件已在 `.gitignore` 中。不要把配置文件、数据库或照片备份公开分享。

## 可选升级：对接 picframe3（需树莓派 4／400／5）

> 树莓派 3B 不支持 `picframe3`，当前方案请跳过本节。

推荐把本应用与 picframe3 安装在同一台树莓派上。路径跳转使用的是本机绝对路径；如果应用在另一台电脑上运行，即使网络互通，电脑上的照片路径也不等于树莓派路径，不能直接保证跳转成功。

1. 按上游固定快照的 `docs/INSTALL.md` 安装并先验证 picframe3 自身播放正常。
2. 创建专用目录，例如 `/home/pi/Pictures/FrameManager`，确保其位于 picframe3 的 `library.picture_folders` 索引范围内，且运行本应用的用户可读写。
3. 在 `.env` 设置：

   ```dotenv
   PICFRAME_URL=http://127.0.0.1:9000
   PHOTO_STORAGE_DIR=/home/pi/Pictures/FrameManager
   DATA_DIR=/home/pi/photo-frame/app/data
   ```

4. 启动本应用，确认左下角显示“picframe3 已连接”。
5. 上传一张测试图，再依次验证单张展示、选中播放、暂停、显示方式、删除和恢复。

本应用通过 `/api/command` 发送 `pause`、`jump`、`set_config` 和 `rescan`。选中幻灯片由本应用服务端调度，picframe3 保持暂停并接收逐张 `jump`，避免两个播放计时器互相抢画面。上传、删除和恢复后会请求上游重新索引；新文件索引时机和实际显示仍须实机验收。

## U 盘或目录导入

先用操作系统将 U 盘以只读方式挂载，再执行：

```bash
npm run import -- "/media/pi/MY_USB" --album "旅行"
```

Windows 示例：

```powershell
npm run import -- "E:\Photos" --album "旅行"
```

命令递归读取最多 200 个支持的图片，复制到本地相册并生成缩略图；不移动、修改或删除源文件。无效图片单独跳过并列出原因。该命令只写入本应用，picframe3 模式下执行后可通过 `POST /api/sync` 请求重新索引。

## 树莓派 3B 独立模式部署（当前方案）

当前方案使用树莓派 3B＋独立网页全屏模式，不安装 `picframe3`。以下假定系统为 **64 位 Raspberry Pi OS Lite**，项目位于 `/home/pi/photo-frame`，用户为 `pi`。

### 1. 安装依赖与构建

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs python3-gpiozero cage chromium
npm ci
npm run build
```

保持 `.env` 中 `PICFRAME_URL` 为空（或删除该项），应用即运行在独立模式。

### 2. 启动后端服务

`deploy/photo-frame@.service` 是应用服务模板，实际以 `%i` 用户的主目录为准。

```bash
command -v node   # 若不是 /usr/bin/node，先修改服务中的 ExecStart
sudo cp deploy/photo-frame@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now photo-frame@pi
systemctl status photo-frame@pi
```

在另一台设备浏览器打开 `http://<树莓派IP>:7100/`，确认管理页和 `/display` 正常后再配置全屏。

### 3. 配置 Chromium 开机全屏（Kiosk）

在 Lite 系统上使用轻量 Wayland 合成器 `cage` 运行 Chromium，避免安装完整桌面环境占用 3B 的 1GB 内存：

```bash
sudo cp deploy/photo-frame-kiosk@.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now photo-frame-kiosk@pi
systemctl status photo-frame-kiosk@pi
```

- 若树莓派系统仓库中 Chromium 命令为 `chromium-browser`，请先修改服务中的路径。
- 若 `cage` 在你的系统版本上启动失败，可改装带桌面的 Raspberry Pi OS，并在桌面自启动项中执行同样的 `chromium --kiosk http://127.0.0.1:7100/display`。
- 模板已加入 `--touch-events=enabled` 并关闭滑动前进后退，同时将浏览器磁盘缓存限制为 8MB，减少 SD 卡写入。

### 3.1 触摸屏接线与手势

- **接线**：HDMI 线负责图像，另需用 USB 数据线把屏幕的触摸口（Touch / USB）连到树莓派 3B 的 USB-A 口；电容触摸在 Raspberry Pi OS 上免驱。
- **全屏页手势**：左滑下一张、右滑上一张；轻点画面播放／暂停；底部按钮可前后切换、暂停和退出全屏。
- **管理页**：可直接用手指点选缩略图、勾选照片和点击“展示此张／播放已选”。

### 4. 1GB 内存优化（建议）

```bash
sudo dphys-swapfile swapoff
sudo sed -i 's/^CONF_SWAPSIZE=.*/CONF_SWAPSIZE=1024/' /etc/dphys-swapfile
sudo dphys-swapfile setup
sudo dphys-swapfile swapon
```

上传前建议将手机原图压缩至长边 1920 像素以内，避免全屏页加载超大原图时卡顿或闪屏。

### 5. GPIO 三按键

三按键脚本位于 `hardware/gpio_buttons.py`：GPIO17 上一张、GPIO27 播放／暂停、GPIO22 下一张，按键另一端接 GND，内部上拉，50ms 防抖。安装 `python3-gpiozero` 后可运行：

```bash
python3 hardware/gpio_buttons.py
```

需要自启动时安装 `deploy/photo-frame-buttons@.service`。GPIO 脚本不直接关机，避免长按误触或权限不明确造成意外。网页关机 API 也默认关闭；启用前必须单独验证当前用户的 `systemctl poweroff` 权限。

## 测试与验证

```bash
npm test          # 后端完整流程、picframe3 模拟服务和重启恢复
npm run lint      # TypeScript / React 规范检查
npm run build     # 生产构建
npx playwright install chromium  # 首次浏览器测试前
npm run test:e2e  # 自动启动临时生产服务，结束后关闭
```

当前验证结果：

- 3 组 Node 接口测试通过：上传播放回收站流程、picframe3 命令格式，以及重启后保留选集并恢复播放。
- 1 组真实 Chromium 端到端流程通过：10 张样图加载、勾选、选中播放、单张展示、实际上传、新建相册、全屏键盘切换和移动端导航。
- 生产构建与 ESLint 通过。
- 验证截图保存在 `验证截图/`。

浏览器测试使用 `.e2e-data`，不会使用正式 `data` 相册。**树莓派 3B 上的 GPIO、LCD、Chromium 全屏长时间运行、大图切图流畅度、U 盘硬件挂载、异常断电和 24 小时稳定性尚未实测，不能据此标记硬件验收通过。**

## 数据与备份

```text
data/
  db.json       # 相册、照片元数据、回收站和播放状态
  photos/       # 默认原图目录，可由 PHOTO_STORAGE_DIR 改到别处
  thumbs/       # 可重新生成的缩略图
  trash/        # 应用自己的回收站
  tmp/          # 上传临时文件
```

备份至少包含 `db.json`、原图目录和需要的回收站内容。应用回收站与 picframe3 自己的 Removed／deleted 机制是两套目录，本应用只直接管理前者。

## 代码结构

```text
src/                 React 管理页、全屏页、组件和类型
server/app.mjs       HTTP API、SSE、上传与媒体路由
server/store.mjs     原子持久化、图片校验、缩略图、回收站
server/playback.mjs  服务端播放状态机与定时器
server/picframe.mjs  picframe3 隔离适配层（预留）
server/import-cli.mjs 非破坏式目录导入
hardware/            树莓派 GPIO 按键桥接
deploy/              systemd 模板（后端、Chromium 全屏、GPIO 按键）
```

蓝牙 OBEX、Syncthing／SMB 属于系统层可选配置，不由这个网页应用伪造实现；USB Gadget 在树莓派 3B 上不可用。其步骤与兼容性边界见上级《03-实施与验收》。
