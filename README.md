# Jade Bead Studio

**国风拼豆图纸生成器** —— 把喜欢的画卷变成一颗颗拼豆图纸。支持浏览器直接离线使用，也内置轻量级 **FastAPI + SQLite** 后端，开箱支持账号登录、跨设备同步与短码分享。

## 核心亮点

- **国风体验**：内置宣纸朱砂、天青汝窑、松烟墨韵（暗夜）、缃绮宫灯 4 套皮肤，支持圆形拼豆 / 温润玉豆 / 像素方块渲染与自定义朱砂篆印落款。
- **图片一键转图纸**：自由裁剪取景，CIELAB 感知色差精准配色，支持 Floyd / Bayer 抖动、亮度对比度饱和度微调、边缘智能抠底与杂色自动归并。
- **高效绘制与拼搭**：画笔 / 橡皮 / 填充 / 吸管 / 选区 / 平移缩放齐全，支持左右、上下、四象对称绘制；内置 2.6mm / 5.0mm 实寸与豆板换算、拼搭单色高亮打卡。
- **高清导出与分享**：一键导出带坐标、色号、用量清单与篆印的高清施工图 PNG、成品效果图 PNG、JSON 备份，以及 `?sharecode=XXXXXXXXXX` 短码分享复刻。

## 快速开始（小白友好）

### 方式一：免安装直接体验（纯本地版）

不想装环境的话，下载本项目后，直接用浏览器双击打开 `static/index.html` 即可使用全部绘图、转图与导出功能（作品保存在当前浏览器本地）。

### 方式二：启动完整服务（支持账号同步与短码分享）

提前安装 [Python 3.11 或 3.12](https://www.google.com/search?q=https%3A%2F%2Fwww.python.org%2Fdownloads%2F)，在项目根目录打开终端，依次粘贴下面 3 条命令：

**Windows（PowerShell）**

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py
```

**macOS / Linux**

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

看到终端提示运行成功后，用浏览器打开 **http://127.0.0.1:8000** 即可开始使用（首次启动会自动在当前目录生成 `douzi_xuanji.db` 数据库文件；按 `Ctrl + C` 停止服务，下次只需运行最后一条命令）。

## 3 分钟上手指南

1. **新建或导入**：首页点击「新建空白画布」起稿，或进入「画卷转图纸」上传图片（也可点选内置国风范图快速试玩）。
2. **精修图纸**：左侧选画笔/油漆桶等工具，顶部可开启「四象对称」或切换「温润玉豆」质感；右侧挑选丹青色卡。
3. **对照拼搭**：点击顶部「拼搭打卡」，再点右侧色卡即可单独高亮该色位置，拼完一色勾选一色，自动统计进度与成品厘米尺寸。
4. **导出与分享**：点右上角「导出图纸」，定制 2–4 字篆印落款后即可保存高清施工图 PNG，或生成 10 位分享码发给好友一键复刻。

## 服务器部署配置（可选）

程序通过环境变量读取配置，无需额外数据库服务：

| 环境变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `DXJ_TOKEN_SECRET` | 登录令牌签名密钥（上线部署务必固定，否则重启后需重新登录） | 每次启动随机生成 |
| `DXJ_DB_PATH` | SQLite 数据库文件路径（建议使用持久化可写目录） | `./douzi_xuanji.db` |
| `PORT` | 服务监听端口 | `8000` |
| `DXJ_ALLOWED_ORIGINS` | 允许跨域访问的前端域名，多个用逗号分隔 | 空（仅允许同源） |

> 安全说明：接口内置单 IP 限流（登录/注册 10 次/分钟，创建分享 30 次/分钟），分享请求上限 2 MiB。使用 Nginx / Caddy 反向代理时，请透传真实客户端 IP 并启用 HTTPS；健康检查地址为 `GET /api/health`。

## 项目结构

```text
.
├── server.py           # FastAPI 后端服务、鉴权、限流与静态页面托管
├── schema.sql          # SQLite 四表结构（users / palettes / projects / shares）
├── requirements.txt    # Python 依赖
└── static/
    ├── index.html      # 前端入口（可直接双击离线打开）
    └── js/
        ├── catalog.js      # 内置传统色卡与示例画稿
        ├── editor-core.js  # CIELAB 配色映射与撤销快照
        ├── workspace.js    # 账号隔离存储、增量同步与备份恢复
        └── app.js          # 编辑器、转图工作台与接口交互
```

## 主要后端接口

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` · `/api/auth/login` | 自定义账号密码注册 / 登录 |
| `GET` / `PUT` | `/api/auth/me` · `/api/user/prefs` | 获取当前用户 / 保存主题与篆印偏好 |
| `GET` / `POST` / `DELETE` | `/api/projects` | 画稿增删改查 |
| `POST` | `/api/projects/batch-sync` | 增量或全量同步画稿与色卡（含冲突副本保护） |
| `GET` / `POST` / `DELETE` | `/api/palettes` | 色卡增删改查 |
| `POST` / `GET` | `/api/shares` · `/api/shares/{code}` | 创建与查看 10 位短码分享快照（`/fork` 记录复刻） |
