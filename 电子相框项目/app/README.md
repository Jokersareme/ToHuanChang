# 本地电子相框管理应用

React＋TypeScript 管理界面，Node.js＋Express 本地服务，Sharp 图片校验与缩略图。默认以独立模式运行；配置后可作为 picframe3 的选中播放与导入管理扩展。

## 已实现

- 相册创建、照片搜索、缩略图网格和本地空间显示。
- JPEG、PNG、WebP、GIF 批量上传；扩展名与真实解码双重检查，单张默认最大 20MB、单批最多 200 张。
- 临时文件校验后原子入库，随机存储名防止覆盖原图，自动生成应用 EXIF 方向的缩略图。
- 单张展示并保持；多选播放；顺序／随机；5、10、30、60 秒间隔；完整适应／填充。
- 播放状态由服务端统一计时，多个页面通过 SSE 同步；重启后保留选集并从当前照片恢复播放。
- 独立全屏展示页采用氛围虚化背景＋柔和交叉淡入切换，**无底部切换按钮栏、无顶栏**，画面左上角只有一组设置齿轮＋当前播放模式状态标签（顺序播放 / 随机播放 / 不播放，纯显示不可点击）。两者在**无点击/触摸操作满 5 秒后一起平滑变为半透明（opacity 0.4，光标同时隐藏）**，点击屏幕或操作设置后恢复清晰。播放方式只在设置弹层里切换（**顺序 / 随机 / 不播放**），**单击画面不再暂停/继续播放**；弹层内另有切换间隔、画面比例与手机扫码二维码。手势与键盘保留：左右滑动手动切图、←/→ 切图、F 全屏、Esc 关闭设置。
- **本地音乐播放器**：支持 MP3 / M4A / AAC / FLAC / WAV / OGG / OPUS 本地音乐上传与目录导入（`npm run import:music`），存于 `data/music/`。管理页有“音乐库”管理界面，全屏展示页左上角有音乐按钮与悬浮播放器（进度拖拽、列表循环/随机/单曲循环、音量、曲库点播），音乐与幻灯片独立播放，声音由 `/display` 全屏页输出。
- **手机扫码上传图片、音乐与其他文件**：独立移动上传页 `/upload` 和二维码组件（展示页左上角设置弹层内、管理页顶栏“扫码上传”按钮均可调出）。二维码在本地浏览器生成，不依赖任何外部二维码网站。照片与普通文件默认存进页面所选相册（默认 **`手机上传`**），对应 `data/photos/<相册>/` 与 `data/files/<相册>/`；音频自动存入音乐库 `data/music/`。
- **非图片文件**：网页/扫码上传除 JPEG、PNG、WebP、GIF 外还支持 PDF、压缩包、文档等普通文件（默认单文件 200MB；`.exe/.bat/.sh` 等可执行脚本拒绝上传）。非图片文件存入 `app/data/files/` 与数据库 `files` 列表，**绝不进入幻灯片播放池**；可在相册管理页对应相册和回收站中查看、下载、恢复或删除。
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
- 手机上传页：`http://localhost:7100/upload`（手机扫码后会自动指向相框的局域网 IP）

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
| `MAX_UPLOAD_MB` | `20` | 单张图片上传上限（MB） |
| `MAX_FILE_UPLOAD_MB` | `200` | 非图片单文件上传上限（MB） |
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

命令递归读取最多 200 个支持的图片扩展名文件，复制到本地相册并生成缩略图；不移动、修改或删除源文件。损坏文件单独跳过并列出原因，非图片扩展名文件单独计为“跳过非图片”。部分文件失败时退出码为 `2`（全部成功为 `0`），不要把退出码 2 当作整批失败。

- **服务在线时（推荐）**：CLI 默认把目录路径交给本机正在运行的相框服务（`POST http://127.0.0.1:7100/api/import`）执行导入，直接写入服务内存与 SSE 通知，相册立即可见，且不会被服务的后续保存覆盖。该接口仅允许 `127.0.0.1`／`::1` 回环地址调用；若 `.env` 中设置了 `APP_USER`／`APP_PASSWORD`，CLI 会自动读取并附带 Basic Auth（认证失败会直接报错，不会误走离线直写）。
- **离线回退**：只有连不上本机服务时才回退为本地直写 `db.json`。请勿让离线导入与另一个正在运行同一 `DATA_DIR` 的服务进程同时写库。可用 `--url http://127.0.0.1:端口` 指定服务地址。
- **路径可见性**：systemd 服务启用了 `PrivateTmp=true`，因此传给在线服务的目录必须是服务也能看到的真实路径（如 `/media/...` 挂载点或用户主目录），不要传 SSH 会话临时建在 `/tmp` 下的测试目录。挂载在 `/media` 或 `/run/media` 下的 U 盘不受 `PrivateTmp` 影响。

## 本地音乐播放器与上传默认保存位置

### 上传后文件默认存在哪？

`DATA_DIR` 默认是 `app/data`（在 Pi 4 当前部署中为 `/home/gsv/photo-frame/app/data`）。各类文件默认位置如下（可用环境变量调整根目录）：

| 上传方式 / 类型 | 默认相册 | 磁盘目录 | 数据库与备注 |
|---|---|---|---|
| 手机扫码 `/upload` 上传照片 | **`手机上传`**（页面下拉框可改选其他相册或“＋新建相册”） | `app/data/photos/<相册名>/`（随机文件名保留原扩展名） | `db.json` 的 `photos`；缩略图在 `app/data/thumbs/` |
| 管理页“导入照片”上传照片 | 弹窗所选相册（默认当前相册或 `收藏`） | `app/data/photos/<相册名>/` | 同上 |
| 手机“选择其他文件”/普通非图片文件（PDF、zip 等） | 同上（默认 `手机上传`） | `app/data/files/<相册名>/` | `db.json` 的 `files`；不进幻灯片，可下载/进回收站 |
| 本地音乐（手机页“选择本地音乐”、音乐库上传，或直接拖到通用上传里识别为音频的文件） | **不占相册**，统一进音乐库 | **`app/data/music/`**（随机文件名 + 原扩展名，如 `xxx.mp3`） | `db.json` 的 `musicTracks` 与 `music` 播放状态；可用 `MUSIC_STORAGE_DIR` 改音乐根目录 |

目录导入命令（`npm run import` / `npm run import:music`）也是复制到上述 `photos/` 或 `music/` 目录，源文件不动。

### 本地音乐播放器用法

- **支持格式与限制**：`.mp3 .m4a .aac .flac .wav .ogg .oga .opus`，除扩展名外服务端会检查音频文件头魔数（拒绝把改后缀的伪音频/可执行文件传进来）。单首默认上限 **50MB**（`MAX_MUSIC_UPLOAD_MB` 可调），音乐上传单批最多 100 个（接口 `POST /api/music/upload`，字段名 `music`）。浏览器实际播放编码兼容性以 Chromium 解码器为准（MP3 / FLAC / WAV / OGG Vorbis 均实测或通用支持）。
- **管理页 → 音乐库**：侧栏“管理”下新增“音乐库”入口。含当前曲目控制台、播放模式（列表循环/随机/单曲循环）、音量滑块、点击/拖拽批量上传、曲目点播、行内重命名（铅笔图标）和确认后永久删除（同时删除 `data/music/` 下对应音频文件，不进回收站）。
- **全屏 `/display` 音乐按钮**：左上角音乐图标与齿轮、播放模式状态标签同组，5 秒无点击一起变淡为 `opacity: 0.4`。点开悬浮播放器可操作进度拖拽、播放控制、模式循环、音量、曲库点播和面板内添加音乐；关闭面板后音乐继续播放，与幻灯片播放互不影响。
- **发声与自动播放策略**：服务端只保存音乐状态（`music.isPlaying` / `currentTrackId` / `order` / `volume`），真正的 `<audio>` 元素只挂载在全屏展示页 `/display`（Kiosk 与 VNC 浏览器启动参数均带 `--autoplay-policy=no-user-gesture-required`，因此远程点播放或切换下一首都能直接响）。同一局域网其他电脑浏览器打开 `/display` 也会播放（未带免手势策略的浏览器若拦截，面板会出现“点击开启声音”按钮）。
- **本机目录批量导入音乐**：在树莓派项目 **`app/` 目录**下执行（`package.json` 在 `app/` 里，勿在上一级目录执行）：

  ```bash
  cd ~/photo-frame/app
  npm run import:music -- "/绝对路径/音乐文件夹"
  ```

  脚本递归最多读取 200 个音频文件，通过回环接口 `POST /api/music/import` 交给运行中的服务复制到 `data/music/`（`move: false`，源文件保留；仅允许 `127.0.0.1`/`::1` 本机调用；`PrivateTmp=true` 下目录不要放在仅当前 SSH 会话可见的 `/tmp` 私有路径，放用户主目录或挂载点）。部分失败退出码为 `2`。

- **音乐相关接口**：`GET /media/music/:id`（支持 HTTP Range 的音频流）、`POST /api/music/upload`、`POST /api/music/import`（回环）、`POST /api/music/play`（可带 `trackId`）、`POST /api/music/command`（`next`/`previous`/`pause`/`resume`/`toggle`）、`PUT /api/music`（`order`/`volume`/`currentTrackId`）、`PATCH /api/music/:id`（`title`/`duration`）、`DELETE /api/music/:id`。音乐状态与列表随 `/api/state` 和 SSE `/api/events` 同步。

## 一键部署与一键运行脚本（推荐）

`deploy/` 下提供两个直接执行的脚本（**不要 `source`**，用 `bash` 运行或直接 `./` 执行；换行符均为 LF）：

- **`deploy/deploy.sh`（一键部署）**：在目标树莓派本机执行一次，完成系统依赖检查/安装、本机生产依赖安装（自动检测并修复跨架构拷贝导致的 `sharp` 不匹配）、前端 `dist` 检查、通过 `env.sh` 生成 `app/.env`、把渲染好真实绝对路径与二进制路径的 systemd 服务写入 `/etc/systemd/system/`、设置开机自启并重启等待健康检查通过。
- **`deploy/run.sh`（一键运行）**：不安装系统服务，直接拉起后端用于调试或临时运行；支持前台、`--daemon` 后台、`--status`、`--stop`、临时换端口/换 IP（默认不改 `app/.env`）以及 `--kiosk`/`--window` 拉起本机浏览器。

### 一键部署（在树莓派上执行）

```bash
cd ~/photo-frame   # 或项目解压后的根目录（内含 app/、deploy/、hardware/）

# 已接 HDMI 触摸屏的标准部署（后端 + cage 全屏 Kiosk，开机自启）
bash deploy/deploy.sh

# 无显示器验证部署（后端 + Kiosk + VNC 预览三件套；MobaXterm 连 IP:5901 看画面）
bash deploy/deploy.sh --with-vnc

# 纯远程预览、不启动物理屏 Kiosk（省内存）
bash deploy/deploy.sh --no-kiosk --with-vnc

# 手动指定 IP / 端口 / 运行用户 / 换端口 VNC 密码
bash deploy/deploy.sh --ip 192.168.1.50 --port 7100 --user gsv --vnc-password 123456
```

常用选项说明（`bash deploy/deploy.sh --help` 查看全部）：

| 选项 | 作用 |
|---|---|
| `--ip` / `--port` / `--host` / `--public-url` / `--upload-url` / `--display-url` | 透传给 `deploy/env.sh` 并写入 `app/.env`（保留密码、`PICFRAME_URL` 等其他键） |
| `--user <用户>` | 运行服务的普通 Linux 用户；`sudo` 执行时默认取 `SUDO_USER`，拒绝 root 运行 |
| `--no-kiosk` | 不部署物理屏 cage Kiosk；若之前已启用会自动停用（部署目录也不必是 `/home/<用户>/photo-frame`，脚本按脚本位置自动定位项目根目录并写入单元） |
| `--with-vnc` / `--no-vnc` | 安装/启用或停用/禁用 `photo-frame-vnc`、`photo-frame-vnc-browser`、`photo-frame-x11vnc` 三个预览服务（VNC 模板在 `deploy/` 中，勿手工复制未渲染占位符的文件） |
| `--vnc-port` / `--vnc-password` | VNC 端口与密码（默认 `5901` / `123456`，也可用 `FRAME_VNC_PORT` / `FRAME_VNC_PASSWORD` 环境变量指定），仅限可信局域网 |
| `--with-buttons` | 同时安装并启用 GPIO 三按键服务（自动装 `python3-gpiozero`） |
| `--build` | 强制在板子上执行完整 `npm install --include=dev && npm run build`（需 Node ≥ 20.19；Pi 4 的 32 位 Node 18 不支持，请用电脑构建好的 `dist/`） |
| `--skip-apt` | 不自动 apt 安装缺失系统包，缺依赖直接报错退出 |

重复执行 `deploy.sh` 是幂等的（用于升级代码后的重新部署）：`npm install --omit=dev` 为增量更新；若检测到 `node_modules` 里的 `sharp` 来自 Windows 或另一架构，会自动清空 `node_modules` 在本机重装。`deploy.sh` 会把服务单元渲染到 `/etc/systemd/system/`（含真实的 `WorkingDirectory`、`EnvironmentFile`、node/cage/chromium 绝对路径），同一台机器只部署一份相框。它不会触碰机器上已有的其他服务（如 `wayvnc`、`baby-monitor` 等）。

### 一键运行（调试/临时运行，免安装系统服务）

```bash
# 前台启动（Ctrl+C 停止），自动 source env.sh 导出变量；默认不改 app/.env
bash deploy/run.sh

# 临时用别的端口后台跑（适合 7100 已被 systemd 服务占用时调试；关闭 SSH/终端后仍运行）
bash deploy/run.sh --port 7101 --daemon
bash deploy/run.sh --status --port 7101
bash deploy/run.sh --stop

# 临时指定 IP/端口并同步写入 .env（显式加 --write-env 才写）
bash deploy/run.sh --port 8088 --ip 192.168.1.50 --write-env

# 后端启动后在本机 DISPLAY 上打开全屏页（未设 DISPLAY 时优先用已存在的 :99，否则 :0）
bash deploy/run.sh --kiosk
```

`run.sh` 特性：

- 启动前自检 `sharp` 是否可加载（不可加载先自动 `npm install --omit=dev`），检测目标端口是否已被占用（被占用时给出清晰提示而非 EADDRINUSE 堆栈）。
- 后台模式在带 systemd 用户总线的 Linux 上优先用 `systemd-run --user --unit=photo-frame-run.service --collect` 托管，脱离 SSH 会话的 cgroup（普通 `nohup &` 会在 SSH 会话结束被 session scope 回收）；日志用 `journalctl --user -u photo-frame-run.service -f` 查看。无用户总线的环境（含 Windows Git Bash）自动回退为 `nohup` 后台进程，日志写入 `app/data/.run/run.log`。
- 进程 PID 记录与匹配校验防误杀，`--stop` 只停由 `run.sh` 拉起的进程，不会动 `photo-frame@<用户>` 系统服务。
- 在 Windows 电脑本机调试也可直接运行 `bash deploy/run.sh`（自动用 node 枚举网卡 IPv4，无需 Linux `ip` 命令）。

## 树莓派 3B 独立模式部署（当前方案）

当前方案使用树莓派 3B＋独立网页全屏模式，不安装 `picframe3`。以下假定系统为 **64 位 Raspberry Pi OS Lite**，项目位于 `/home/pi/photo-frame`，用户为 `pi`。**推荐直接用上面的 `bash deploy/deploy.sh` 一键部署**；下面手动步骤供理解原理或特殊定制参考。

### 1. 安装依赖与构建

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs python3-gpiozero cage chromium
npm ci
npm run build
```

保持 `.env` 中 `PICFRAME_URL` 为空（或删除该项），应用即运行在独立模式。

首次部署或换网络/换机器后，建议执行一次环境变量脚本生成 `.env` 中的端口和二维码地址：

```bash
source deploy/env.sh          # 自动探测局域网 IP 并写入 ~/photo-frame/app/.env
source deploy/env.sh --restart # 或加 --restart 在写完 .env 后自动重启后端与 Kiosk
```

### 2. 启动后端服务

`deploy/photo-frame@.service` 是应用服务模板，`WorkingDirectory` 与 `EnvironmentFile` 使用 `/home/%i/photo-frame/app`。注意系统级 systemd 服务中的 `%h` 指的是 root 的家目录 `/root`（曾导致 `status=200/CHDIR` 权限失败），不要改回 `%h`。若用户家目录不在 `/home/<用户名>`，部署时把服务文件中的路径改为实际绝对路径。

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
- Kiosk 模板已在 32 位 Raspberry Pi OS 12（Bookworm）Lite 上实测通过：显式指定 `LIBSEAT_BACKEND=logind`、`TTYPath=/dev/tty2`、`StandardInput=tty`（默认走 `libseat/seatd` 在无控制台 TTY 的系统服务下会报 `Could not open target tty: Permission denied` 并超时退出），以及 `TimeoutStopSec=10`（避免异常卡死时拖慢关机/重启 90 秒）。服务运行后图形界面切到第 2 虚拟终端（`tty2`）。

### 3.1 触摸屏接线与手势

- **接线**：HDMI 线负责图像，另需用 USB 数据线把屏幕的触摸口（Touch / USB）连到树莓派 3B 的 USB-A 口；电容触摸在 Raspberry Pi OS 上免驱。
- **全屏页界面与手势**：画面底部没有切换按钮，顶部也没有标题栏，左上角只有齿轮设置图标和右侧当前播放模式状态标签（纯显示）。两者在 5 秒不点击屏幕后一起变淡为半透明，点击屏幕任意位置恢复清晰。左滑下一张、右滑上一张；**单击画面不会改变播放/暂停状态**（只唤醒左上角显示）；要切换顺序/随机/不播放只能点左上角齿轮进入设置面板操作。键盘 `F` 进入/退出全屏、`Esc` 关闭设置、方向键 ←/→ 切图。
- **管理页**：可直接用手指点选缩略图、勾选照片和点击“展示此张／播放已选”；顶栏“扫码上传”可展示二维码弹窗，非图片文件在照片网格下方以文件卡片显示并可下载。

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

## 在树莓派 4 上预验证（含 32 位系统、无显示器）与迁移到 3B

项目目标机是树莓派 3B（64 位 Raspberry Pi OS Lite + Node 20）。若手头先用树莓派 4 验证，下面做法已在真实 Pi 4B 上跑通：

### 1. Pi 4 上运行独立模式的兼容性要点

- **架构与 Node**：当前这台 Pi 4 刷的是 32 位系统（`armv7l`，Raspbian 12 Bookworm）。NodeSource 与 Node 官方从 Node 19 起不再提供 `armv7l` 构建，但 Debian/Raspbian 仓库自带的 Node `18.20.4` 满足本项目后端与 sharp `0.34.5` 的运行要求（sharp 提供 `@img/sharp-linux-arm` 32 位 ARM 预编译包，libvips `8.17.3` 实测可用）。前端 `dist/` 在电脑端 `npm run build` 预先构建，不需要在 32 位系统上跑 Vite（Vite 7 声明 Node >=20，仅用于开发/构建）。最终部署到 3B 仍推荐 64 位 Raspberry Pi OS Lite + Node 20（arm64 有 NodeSource 官方包）。
- **安装生产依赖必须在目标板本机执行**：`npm ci --omit=dev`（让 sharp 下载本机架构二进制），**不要从 Windows 或别的机器复制 `node_modules`**。构建产物 `dist/` 可以直接复制。
- 保持 `.env` 中 `PICFRAME_URL` 为空（独立模式），与 3B 最终方案一致；不要为了用 Pi 4 而顺手开启 `picframe3`，否则验证的就不是 3B 的运行模式。

### 2. 不接显示器时用 MobaXterm 看实时画面

相框 `/display` 本身就是网页，没接 HDMI 显示器时有两条直接路径：

- **浏览器（最流畅）**：同一局域网电脑/手机打开 `http://<树莓派IP>:7100/display` 按 F11 全屏；管理页为 `http://<树莓派IP>:7100/`。
- **MobaXterm VNC 客户端（查看 Pi 上真实 Chromium 窗口）**：在 Pi 上跑一套与 `cage`（HDMI 物理屏）相互独立的 `Xvfb :99` + Chromium + `x11vnc`（5901 端口），不干扰机器原有的 `wayvnc`（5900 端口）。本机当前 Pi 4 已通过 `bash deploy/deploy.sh --with-vnc` 配置并启用这三个服务（`photo-frame-vnc`、`photo-frame-vnc-browser`、`photo-frame-x11vnc`，模板位于 `deploy/`，由脚本渲染占位符后安装）：
  - MobaXterm → Session → **VNC** → Remote hostname 填当前相框 IP（`source deploy/env.sh` 输出的 `FRAME_LAN_IP`），Port **`5901`** → 密码 **`123456`**（仅限家庭可信局域网，改密码用 `x11vnc -storepasswd` 并修改服务参数）。当前这台 Pi 4 的 IP 为 `10.0.30.222`，IP 变化时以 `source deploy/env.sh` 输出为准。
  - 虚拟屏幕分辨率固定为 `1024x600`，正好模拟 10.1 英寸屏标称分辨率。
  - **以后接上 HDMI 屏/电视正式用 HDMI Kiosk 时**，建议停掉并禁用这三套预览服务，让 Pi 只跑一个 Chromium（省内存）：`sudo systemctl disable --now photo-frame-x11vnc photo-frame-vnc-browser photo-frame-vnc`。

### 3. 从 Pi 4 迁移照片与配置到 3B

数据库 `data/db.json` 只记录 `album` 与 `storedName`，原图路径在运行时由 `PHOTO_STORAGE_DIR` 拼出（`server/store.mjs` 的 `photoPath`），因此只要部署目录结构一致，数据可以整体搬走：

1. 两台机器都先停止后端服务：`sudo systemctl stop photo-frame@<用户>`（3B 上尚未部署则跳过）。
2. 在 Pi 4 上打包 `data/` 中的 `db.json`、`photos/`、`files/`、`music/`、`thumbs/`、`trash/`（**不要打包 `tmp/`**；为防打包期间写入，先在停止服务状态下打包）。
3. 在 3B 上用 **64 位 Raspberry Pi OS Lite** 干净安装系统后，把项目代码与电脑预构建的 `dist/` 拷到 `/home/pi/photo-frame`（注意别把 Pi 4 32 位或 Windows 的 `node_modules` 直接拷过去，`deploy.sh` 虽会自动检测修复 `sharp`，但干净拷贝更省事），执行 `bash deploy/deploy.sh` 即可自动安装依赖、渲染服务并启动（3B 上同样建议全新烧录系统，不要直接拔 Pi 4 的 32 位 SD 卡插 3B）。
4. 若要迁移已传照片：先在 3B 上 `sudo systemctl stop photo-frame@pi`，把第 2 步的 `data/` 内容解压到 3B 的 `app/data/`，执行 `source deploy/env.sh --restart`（或 `sudo systemctl restart photo-frame@pi`）。在 Pi 4 上传好的照片、非图片文件、相册、播放选集会完整保留，无需重传。
5. **性能结论不能平移**：Pi 4 通过不代表 3B 通过。3B 上必须复测 PF-T06（大图切图延迟）、PF-T13（连续 24 小时与 `vcgencmd get_throttled` 欠压）、物理触摸屏手势与屏幕供电拓扑。照片建议长边 ≤1920 像素。

## 测试与验证

```bash
npm test          # 后端完整流程、picframe3 模拟服务和重启恢复
npm run lint      # TypeScript / React 规范检查
npm run build     # 生产构建
npx playwright install chromium  # 首次浏览器测试前
npm run test:e2e  # 自动启动临时生产服务，结束后关闭
```

当前验证结果：

- 5 项 Node 接口测试通过：上传播放回收站流程、picframe3 命令格式、重启后保留选集并恢复播放、目录导入由运行中服务执行且不丢记录（含非图片计数与源文件保留），以及导入接口本机回环限制。上述 5 项在电脑（Node 24）和 Pi 4 本机（Node 18.20.4 armv7l）均全部通过。
- 1 组真实 Chromium 端到端流程通过：10 张样图加载、勾选、选中播放、单张展示、实际上传、新建相册、全屏键盘切换和移动端导航。
- 生产构建与 ESLint 通过。
- 验证截图保存在 `验证截图/`（含 Pi 4 远程画面实测截图 `Pi4_远程全屏验证.png`）。

浏览器测试使用 `.e2e-data`，不会使用正式 `data` 相册。**重复运行 e2e 前请先删除 `app/.e2e-data` 目录**：该目录不会在两次测试间自动清空，残留上一次导入的照片会导致初始 10 张断言失败。

Pi 4（`cyraspi4`，10.0.30.222，1GB 内存 32 位系统）无显示器实机验证结果见上级《03-实施与验收》测试记录表。**树莓派 3B 上的物理 LCD、电容触摸硬件输入、Chromium 在 3B 上的大图切图流畅度、U 盘硬件插入挂载、异常断电和 3B 上 24 小时稳定性尚未实测，不能据此标记硬件验收通过。**

## 网络与地址环境变量（`deploy/env.sh`）

IP 地址、端口和对外链接这类后续会变动的值统一用环境变量管理，不要写死进代码或 systemd 命令行。

### 为什么既 source 又写 `.env`

在终端里 `source` 脚本导出的变量只对当前终端（及其子进程）有效；而 **systemd 服务是系统拉起的，读不到你终端里 `source` 出来的临时变量**。因此 `deploy/env.sh` 同时做两件事：

1. 在当前 shell 里 `export` 所有相关变量（方便当前终端里的 `npm run import`、脚本等直接读取）；
2. 把网络/地址类变量原子写入 `app/.env`（systemd 服务模板通过 `EnvironmentFile=/home/%i/photo-frame/app/.env` 加载它），保留 `.env` 里原有的密码、`PICFRAME_URL` 等其他配置行，重复 `source` 不会产生重复块。

### 移植后 / 换网络后的用法

在新树莓派或换过网络环境的机器上，进入项目根目录执行：

```bash
# 自动探测当前局域网 IP（默认读取 默认路由 src 地址），写入 .env 并导出变量
source deploy/env.sh

# 写完顺便重启后端和 Kiosk 服务，让二维码与新地址立即生效
source deploy/env.sh --restart
```

常用覆盖方式（传参数给 `source` 是最稳妥的写法）：

```bash
source deploy/env.sh --ip 192.168.1.50                 # 手动指定相框局域网 IP
source deploy/env.sh --port 8088                       # 修改 HTTP 端口
source deploy/env.sh --public-url "https://frame.example.com"  # 指定扫码用的公开地址/域名（自动补 /upload）
source deploy/env.sh --no-write                        # 只导出当前终端变量，不改 .env
source deploy/env.sh --env-file /path/to/.env          # 指定 .env 路径
```

> 注意 Bash 的一个规则：不要写 `FRAME_LAN_IP=1.2.3.4 source deploy/env.sh` 这种“变量赋值紧贴内建命令”的内联前缀形式，Bash 会在 `source` 结束后把这个赋值还原，导致变量前后不一致。用 `--ip` 参数，或者先 `export FRAME_LAN_IP=1.2.3.4; source deploy/env.sh`。在同一个终端里用 `--ip` 换过 IP 后想恢复自动探测，可用新终端执行 `source deploy/env.sh` 或先 `unset FRAME_LAN_IP`。

### 环境变量清单与生效位置

| 变量 | 默认值 | 作用 |
|---|---|---|
| `FRAME_LAN_IP` | 脚本按默认路由自动探测 | 相框所在局域网 IP；用于推导公开地址与 VNC 地址 |
| `FRAME_PORT` / `PORT` | `7100` | 后端监听端口；写入 `.env` 的 `PORT` 后，后端与 Kiosk 全屏 URL 都读取它 |
| `FRAME_HOST` / `HOST` | `0.0.0.0` | 后端监听地址 |
| `FRAME_PUBLIC_URL` | `http://<FRAME_LAN_IP>:<FRAME_PORT>` | 对外公开根地址（如反代域名）；`/api/network-info` 优先用它生成二维码链接 |
| `FRAME_UPLOAD_URL` | `<FRAME_PUBLIC_URL>/upload` | 二维码指向的完整上传页 URL，可单独覆盖 |
| `FRAME_DISPLAY_URL` | `http://127.0.0.1:<PORT>/display` | Kiosk 本地全屏页地址（本机回环，默认不受局域网 IP 变化影响） |
| `FRAME_VNC_PORT` / `FRAME_VNC_ADDRESS` | `5901` / `<FRAME_LAN_IP>:5901` | MobaXterm VNC 远程预览地址（仅信息展示） |
| `FRAME_USER` / `FRAME_DIR` | 当前用户 / `$HOME/photo-frame` | 服务用户与项目根目录 |

对应模板行为：`photo-frame@.service` 的 `ExecStart` 不再硬编码 `--port 7100`，由 `.env` 的 `PORT`/`HOST`（默认 7100/0.0.0.0）驱动；`photo-frame-kiosk@.service`、VNC 浏览器预览单元与按键服务通过 `/bin/sh -c` 读取 `${PORT:-7100}` 或 `${FRAME_DISPLAY_URL}`，因此改 `.env` 的端口后 Kiosk 与 VNC 预览仍然指向正确端口。`env.sh --restart` 总是重启后端，仅在 Kiosk 单元存在时重启 Kiosk，并顺带重启正在运行的 VNC 预览浏览器。

## 手机扫码上传相关接口

- `GET /api/network-info`：若 `.env` 中配置了非空 `FRAME_PUBLIC_URL` / `FRAME_UPLOAD_URL`（`deploy/env.sh` 默认会写入），则把它们放在 `urls`/`uploadUrls` 首位并返回 `configured: true`，二维码直接使用该环境变量地址；若留空则自动枚举局域网网卡 IPv4（优先 `wlan`/`eth` 网卡，排除回环与 `169.254` 链路本地地址；端口取当前请求端口或 `PORT`），返回 `configured: false`。未配置固定地址时，前端若通过非 localhost 地址访问则优先使用当前浏览器源地址推导 `/upload`。
- 上传仍走 `POST /api/upload`（字段名 `photos` 不变），服务端按扩展名/MIME 与真实解码分流：图片校验后入库生成缩略图；非图片文件（禁止 `.exe` 等可执行扩展名、空文件与超限文件）复制入库。`POST /api/files/:id/trash`、`POST /api/files/:id/restore`、`DELETE /api/files/:id`、`GET /api/files/:id/download` 用于文件卡片与回收站操作。

## 数据与备份

```text
data/
  db.json       # 相册、照片、文件与音乐元数据（musicTracks）、音乐播放状态（music）、回收站和幻灯片播放状态
  photos/       # 默认原图目录，可由 PHOTO_STORAGE_DIR 改到别处
  files/        # 上传的非图片、非音频普通文件（按相册分子目录，不参与播放）
  music/        # 本地音乐库音频文件（平铺随机命名，可由 MUSIC_STORAGE_DIR 改到别处）
  thumbs/       # 可重新生成的缩略图
  trash/        # 应用自己的回收站（照片和普通文件共用；音乐删除为直接删除）
  tmp/          # 上传临时文件
```

备份至少包含 `db.json`、`photos/`、`music/`、`files/` 和需要的回收站内容（从旧版本升级时若没有 `files/`、`music/`、`musicTracks` 会自动创建，原有 `db.json` 自动兼容）。应用回收站与 picframe3 自己的 Removed／deleted 机制是两套目录，本应用只直接管理前者。

## 代码结构

```text
src/                 React 管理页、全屏页、组件和类型
server/app.mjs       HTTP API、SSE、上传与媒体路由
server/store.mjs     原子持久化、图片校验、缩略图、回收站
server/playback.mjs  服务端幻灯片播放状态机与定时器
server/music.mjs     音乐播放状态机、格式与音频魔数校验
server/picframe.mjs  picframe3 隔离适配层（预留）
server/import-cli.mjs 照片非破坏式目录导入
server/music-import-cli.mjs 音乐非破坏式目录导入（npm run import:music）
hardware/            树莓派 GPIO 按键桥接
deploy/              env.sh 环境变量脚本、deploy.sh 一键部署、run.sh 一键运行、systemd 模板（后端、Kiosk、VNC 预览、GPIO 按键）
```

蓝牙 OBEX、Syncthing／SMB 属于系统层可选配置，不由这个网页应用伪造实现；USB Gadget 在树莓派 3B 上不可用。其步骤与兼容性边界见上级《03-实施与验收》。
