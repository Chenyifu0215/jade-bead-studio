# jade-bead-studio

**Jade Bead Studio · 国风拼豆图纸生成器**

在浏览器中将图片转换成拼豆图纸，按色卡编辑、统计用豆量、记录制作进度，并导出 PNG 或 JSON。FastAPI 和 SQLite 提供账号登录、跨设备同步与分享码复刻。

## 本地运行

安装 Python 3.11 或 3.12，解压后进入包含 `server.py` 的目录。一个 Python 进程同时提供网页和 API，无需安装数据库服务或构建前端。

**Windows（PowerShell）**

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py
```

**Linux / macOS**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

打开 [本地首页](http://127.0.0.1:8000/)。按 `Ctrl+C` 停止服务。下次启动只需执行对应的最后一条命令。首次运行会根据 `schema.sql` 在项目目录创建 `douzi_xuanji.db`。

## Linux 服务器部署

按上面的 Linux 步骤创建虚拟环境并安装依赖。若系统提示缺少 `venv`，请先安装与 Python 版本对应的虚拟环境软件包。

1. 用 `.venv/bin/python -c "import secrets; print(secrets.token_urlsafe(48))"` 生成一次随机密钥，保存到服务管理器的环境变量 `DXJ_TOKEN_SECRET` 中。重启和升级时沿用该值。未设置时，每次启动都会生成临时密钥，用户需要重新登录。
2. 将 `DXJ_DB_PATH` 设为持久化目录中的数据库文件路径，例如 `/var/lib/jade-bead-studio/douzi_xuanji.db`。预先创建父目录并确保服务账号可写。迁移已有站点时，请先停服并备份原数据库，再复制到指定位置。
3. 用 systemd 或托管平台运行单个实例。工作目录设为项目根目录，启动命令为 `.venv/bin/python server.py`。systemd 的 `ExecStart` 请使用解释器的绝对路径。程序从进程环境读取配置，不会自行加载 `.env`。
4. 服务默认监听 `0.0.0.0:8000`，可用环境变量 `PORT` 修改端口。使用同机 Nginx 或 Caddy 时，将域名根路径下的所有请求转发到 `http://127.0.0.1:8000`，配置 HTTPS，并限制外网直接访问后端端口。

在服务器上执行 `curl -fsS http://127.0.0.1:8000/api/health`，确认返回 `"ok":true`。再从域名首页登录并保存画稿，重启服务后确认画稿仍在。浏览器需要能访问 `cdn.tailwindcss.com` 才能加载完整样式。

### 跨域和请求限制

- 默认只允许同源访问。单独托管前端时，将允许跨域访问 API 的前端来源写入后端环境变量 `DXJ_ALLOWED_ORIGINS`，多个来源用逗号分隔，例如 `https://studio.example.com,https://preview.example.com`。
- 每个 IP 在任意 60 秒内可登录 10 次、注册 10 次、创建分享 30 次。各接口独立计数，成功请求也计入。超限返回 HTTP 429，`Retry-After` 表示需等待的秒数。计数仅保存在当前进程中，重启清零。反向代理应让应用获取真实客户端 IP，避免所有用户共用一个额度。
- 游客可创建分享，整个请求体上限为 2 MiB。画稿宽高各为 4 至 200 格，格子数量须等于宽乘高。附带色卡时，所有非空格子的颜色须存在于该色卡中。

## 前端入口

两种运行方式共用 [static/index.html](static/index.html)。页面通过相对路径加载 `static/js/` 内的脚本，复制或部署时请保留整个 `static` 目录，无需前端构建。

- **完整服务**：按上述步骤启动后访问 [本地首页](http://127.0.0.1:8000/)。后端会在返回页面时注入 `/api` 地址，支持跨设备同步和分享。
- **本地预览**：直接用浏览器打开 `static/index.html`。账号、画稿和分享码只保存在浏览器本地，不会自动同步到后端。


## 数据升级与备份

- SQLite 启用 WAL 模式。请使用本机可写目录，通过 SQLite 备份功能备份，或停服后连同仍存在的 `-wal`、`-shm` 文件一起复制。
- 若升级需要重建旧主键或移除内置色卡的用户 ID 前缀，服务会先在数据库目录生成 `*.before-scoping-*.bak` 备份。若去掉前缀会与已有色卡的 ID 冲突，两条记录都保留原 ID。恢复旧版前请先停服并另存当前数据库，旧备份不含升级后的修改。
- 旧版浏览器数据没有账号归属。新版首次打开时将旧数据关联到当时的登录账号，未登录时归入游客。此后切换账号会切换画稿、色卡和偏好。游客作品不会随登录自动上传。如多人曾共用旧版浏览器，请在升级前分别导出作品并核对账号。
- 浏览器会自动将整包工作区拆成独立的画稿和色卡记录，保留待同步的编辑和删除操作。旧格式会在全部记录写完后才切换。升级时请关闭仍在运行旧版的标签页。如空间不足，先下载备份再清理存储。
- 在「藏稿阁」点「备份画稿与色卡」下载当前空间的 JSON。通过「导入工程或备份」恢复时会创建画稿副本，保留现有作品。备份包含拼搭进度，不含账号、密码、偏好和登录令牌。
- 切换色卡时可先预览再确认。多种颜色合并为一种时，只有原颜色全部完成才会标记新颜色完成。切换和旋转均支持在当前编辑会话内撤销。
- 登录或手动同步时拉取完整列表。后续自动同步仅传输改动的画稿、色卡和删除记录。未同步记录随本地画稿保存，重新登录或手动同步时重试。多设备修改同一画稿仍按更新时间选择版本。

## 编辑与同步规则

- 同一浏览器的不同标签页可以分别编辑不同画稿。收到其他标签页或云端更新的网格、尺寸、色卡时，编辑器以新画面为撤销起点。仅确认保存当前画稿时保留历史记录。
- 如果原画稿在云端已删除，另一台设备的未同步修改会另存为「冲突副本」，原稿保持删除状态。重复提交相同修改不会重复创建副本。
- 画稿名称最长 80 个字符。复制、复刻、导入或图片转换时会为后缀预留长度。旧画稿名称超长时会保留本地修改，改名后可重新同步，其他合规画稿仍可保存。
- 预览分享不会写入色卡。复刻或导入时，遇到 ID 相同但颜色不同的色卡会单独保存，不改动原有色卡。
- 图片读取、选色或转换失败，以及预览没有任何拼豆时，禁止确认生成或覆写。重新得到有效预览后才可继续。

## 目录说明

- `schema.sql`：SQLite 建表语句（`users` / `palettes` / `projects` / `shares` 四张表）
- `server.py`：FastAPI 接口服务 + 静态页面托管（PBKDF2 加盐密码哈希 + HMAC 签名令牌）
- `static/index.html`：Jade Bead Studio国风前端页面
- `static/js/catalog.js`：内置色卡和示例画稿
- `static/js/editor-core.js`：Lab 配色、换色和历史快照
- `static/js/workspace.js`：账号数据、增量变更和备份恢复
- `static/js/app.js`：页面交互、编辑器、转换器和接口调用
- `requirements.txt`：Python 依赖

## 后端接口一览

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | 自定义账号 + 密码注册 |
| `POST` | `/api/auth/login` | 账号密码登录，返回 Bearer Token |
| `GET` | `/api/auth/me` | 获取当前登录用户及偏好 |
| `PUT` | `/api/user/prefs` | 保存国风主题、豆径、篆印落款等个人偏好 |
| `GET` | `/api/projects` | 获取当前账号的全部画稿 |
| `POST` | `/api/projects` | 新建或更新单张画稿 |
| `DELETE` | `/api/projects/{id}` | 软删除画稿 |
| `POST` | `/api/projects/batch-sync` | 批量同步画稿和色卡，`incremental: true` 时仅返回提交的有效记录。`recoveredProjects` 将已删除的原 ID 映射到副本 ID，`rejectedProjects` 列出未写入的画稿和原因 |
| `GET/POST/DELETE` | `/api/palettes` | 自定义色卡增删改查 |
| `POST` | `/api/shares` | 生成 10 位短码分享快照 |
| `GET` | `/api/shares/{code}` | 通过分享码查看图纸快照 |
| `POST` | `/api/shares/{code}/fork` | 记录复刻次数 |
