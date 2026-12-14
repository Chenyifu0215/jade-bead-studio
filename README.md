# jade-bead-studio

**Jade Bead Studio · 国风拼豆图纸生成器**

给网站部署人员请先读 [部署说明](DEPLOY.md)。完整服务需要 Python 和可持久化的 SQLite 数据目录，支持 Docker Compose 部署。

在浏览器中将图片转换成拼豆图纸，按色卡编辑、统计用豆量、记录制作进度，并导出 PNG 或 JSON。FastAPI 和 SQLite 提供账号登录、跨设备同步与分享码复刻。

## 快速启动（3 步）

```bash
# 1. 安装 Python 依赖（推荐 Python 3.12）
pip install -r requirements.txt

# 2. 启动后端服务（首次运行会自动按 schema.sql 初始化 douzi_xuanji.db）
python server.py

# 3. 浏览器打开
# http://127.0.0.1:8000
```

本地未设置 `DXJ_TOKEN_SECRET` 时，每次启动会生成临时签名密钥，重启后需重新登录。正式部署请按 [部署说明](DEPLOY.md) 持久配置密钥。

## 前端入口

两种运行方式共用 [static/index.html](static/index.html)。页面通过相对路径加载 `static/js/` 内的脚本，复制或部署时请保留整个 `static` 目录，无需前端构建。

- **完整服务**：按上述步骤启动后访问 [本地首页](http://127.0.0.1:8000/)。后端会在返回页面时注入 `/api` 地址，支持跨设备同步和分享。
- **本地预览**：直接用浏览器打开 `static/index.html`。账号、画稿和分享码只保存在浏览器本地，不会自动同步到后端。


## 数据升级与备份

- 首次启动新版服务时，旧版 SQLite 数据库会在原目录生成 `*.before-scoping-*.bak` 快照。随后在事务内将画稿和色卡的主键改为 `(user_id, id)`。请妥善保存快照。恢复旧版时须先停服并另存当前数据库，旧快照不含升级后的修改。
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

## 回归测试

在项目根目录运行以下命令。前端使用 Node.js 内置测试工具和模拟 DOM，后端使用临时 SQLite 数据库。

```bash
node tests/editor-sync.test.cjs
python -m unittest discover -s tests -v
```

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
