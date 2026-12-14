# jade-bead-studio 网站部署说明

压缩包只包含程序、文档、部署配置和测试，不含用户数据、登录凭据或已有站点的配置。新部署会初始化空数据库，已有站点升级请先看下方的数据说明。

## 方式一 · Linux 服务器及 Docker Compose

解压并进入包含 `compose.yaml` 的目录。服务器需要 Docker、Compose 插件和 OpenSSL。

```bash
# 首次部署时生成独立密钥。升级时保留原来的 .env。
umask 077
test -e .env || printf 'DXJ_TOKEN_SECRET=%s\n' "$(openssl rand -hex 48)" > .env
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8000/api/health
```

默认端口只在服务器本机开放。如端口冲突，在 `.env` 增加一行 `HOST_PORT=8080` 并调整反向代理目标。可用 `docker compose logs --tail=100 studio` 查看启动日志。

将域名解析到这台服务器，用已有 HTTPS 反向代理转发整个站点根路径。使用 Caddy 时可将下列片段加入 Caddyfile 并替换域名。

```caddyfile
beads.example.com {
    reverse_proxy 127.0.0.1:8000
}
```

## 方式二 · Python 托管平台

- 选择 Python 3.12，构建命令为 `python -m pip install -r requirements.txt`，启动命令为 `python server.py`。使用单实例，工作目录为项目根目录。
- 在平台环境变量中设置 `DXJ_TOKEN_SECRET`，使用独立的长随机值并在重启和升级时保留。平台可通过 `PORT` 指定监听端口，默认为 8000。
- 挂载可写的持久磁盘，例如 `/data`，设置 `DXJ_DB_PATH=/data/jade-bead-studio.db`。父目录须已存在。没有持久磁盘时，重新部署可能丢失账号、画稿和分享记录。
- 若使用 Dockerfile 直接构建，容器进程的 UID 为 10001，需有权写入挂载目录。健康检查路径为 `/api/health`。

## 上线检查

1. 访问 `/api/health`，应返回 `ok` 为 `true` 且 `app` 为 `jade-bead-studio`。
2. 从域名根路径 `/` 打开页面，确认页面样式和四个 `/js/` 脚本正常加载。浏览器需要能访问 `cdn.tailwindcss.com`。
3. 注册测试账号，创建画稿并等待同步。重启服务，登录后确认作品还在。用另一浏览器打开分享链接并复刻。
4. 完整站点由后端提供首页、脚本和 API。只发布 `static/` 到 GitHub Pages 等纯静态服务时仅有本地预览功能，无法跨设备同步和分享。

## 数据、升级与回退

Compose 将数据库保存在命名卷 `studio-data` 中。升级前停止服务并备份数据卷及原有密钥，备份文件放在发布目录之外。更新代码后保留原来的 Compose 项目名称、卷和 `.env`，重新执行 `docker compose up -d --build`。避免使用会删除卷的 `docker compose down -v`。

原有 Python 部署默认使用项目根目录的 `douzi_xuanji.db`。迁移时先停服并备份数据库，复制到持久磁盘后将 `DXJ_DB_PATH` 指向实际文件。恢复旧版前另存当前数据，配合旧代码使用升级前备份。更换签名密钥会使已有登录失效，画稿仍保存在数据库中。
