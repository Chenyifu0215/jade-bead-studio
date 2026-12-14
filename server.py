"""
Jade Bead Studio · 国风拼豆图纸生成器 后端服务 (FastAPI + SQLite)
启动方式:
  pip install -r requirements.txt
  python server.py
默认访问: http://127.0.0.1:8000
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import string
import time
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("DXJ_DB_PATH", str(BASE_DIR / "douzi_xuanji.db")))
SCHEMA_PATH = BASE_DIR / "schema.sql"
STATIC_INDEX = BASE_DIR / "static" / "index.html"
TOKEN_SECRET = os.environ.get("DXJ_TOKEN_SECRET") or secrets.token_urlsafe(48)
TOKEN_TTL_SECONDS = 30 * 24 * 3600  # 30 days

app = FastAPI(title="Jade Bead Studio API", version="1.0.0")
app.mount("/js", StaticFiles(directory=STATIC_INDEX.parent / "js"), name="js")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==================== DB HELPERS ====================
def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    sql = SCHEMA_PATH.read_text(encoding="utf-8")
    with closing(get_conn()) as conn, conn:
        # Rebuild legacy single-key tables atomically. Keep existing IDs and share snapshots.
        conn.execute("BEGIN IMMEDIATE")
        legacy = []
        for table in ("projects", "palettes"):
            columns = conn.execute(f"PRAGMA table_info({table})").fetchall()
            if [col["name"] for col in columns if col["pk"]] == ["id"]:
                legacy.append(table)
        if legacy:
            # Read through a separate connection while the migration holds the writer lock.
            backup = DB_PATH.with_name(f"{DB_PATH.name}.before-scoping-{time.time_ns()}.bak")
            with closing(get_conn()) as source, closing(sqlite3.connect(backup)) as target:
                source.backup(target)
            for table in legacy:
                conn.execute(f"ALTER TABLE {table} RENAME TO legacy_{table}")
        # executescript would implicitly commit the transaction.
        indexes = []
        statement = ""
        for line in sql.splitlines(keepends=True):
            statement += line
            if sqlite3.complete_statement(statement):
                if statement.lstrip().startswith("CREATE INDEX"):
                    indexes.append(statement)
                else:
                    conn.execute(statement)
                statement = ""
        for table in legacy:
            conn.execute(f"INSERT INTO {table} SELECT * FROM legacy_{table}")
            conn.execute(f"DROP TABLE legacy_{table}")
        for statement in indexes:
            conn.execute(statement)


def now_ms() -> int:
    return int(time.time() * 1000)


# ==================== PASSWORD & TOKEN HELPERS ====================
def hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return dk.hex()


def make_token(user_id: str, username: str) -> str:
    payload = json.dumps(
        {"uid": user_id, "u": username, "exp": int(time.time()) + TOKEN_TTL_SECONDS},
        separators=(",", ":"),
    ).encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = hmac.new(TOKEN_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        b64, sig = parts
        expected = hmac.new(TOKEN_SECRET.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        pad = "=" * ((4 - len(b64) % 4) % 4)
        data = json.loads(base64.urlsafe_b64decode(b64 + pad).decode("utf-8"))
        if data.get("exp", 0) < int(time.time()):
            return None
        return data
    except Exception:
        return None


def get_current_user(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="请先登录账号")
    token = authorization[7:].strip()
    claims = verify_token(token)
    if not claims:
        raise HTTPException(status_code=401, detail="登录已失效，请重新登录")
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, nickname, prefs, created_at FROM users WHERE id = ?",
            (claims["uid"],),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="账号不存在")
    return {
        "id": row["id"],
        "username": row["username"],
        "nickname": row["nickname"],
        "prefs": json.loads(row["prefs"]),
        "createdAt": row["created_at"],
    }


def get_optional_user(authorization: Optional[str] = Header(default=None)) -> Optional[Dict[str, Any]]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    try:
        return get_current_user(authorization)
    except HTTPException:
        return None


# ==================== PYDANTIC MODELS ====================
class RegisterReq(BaseModel):
    username: str = Field(..., min_length=2, max_length=32)
    password: str = Field(..., min_length=4, max_length=64)
    nickname: Optional[str] = Field(default=None, max_length=32)


class LoginReq(BaseModel):
    username: str
    password: str


class PrefsReq(BaseModel):
    prefs: Dict[str, Any]


class ProjectUpsertReq(BaseModel):
    id: Optional[str] = None
    name: str = Field(..., min_length=1, max_length=80)
    width: int = Field(..., ge=4, le=200)
    height: int = Field(..., ge=4, le=200)
    paletteId: str
    cells: List[Optional[str]]
    settings: Dict[str, Any] = Field(default_factory=dict)
    completedColors: Dict[str, bool] = Field(default_factory=dict)
    isSample: bool = False
    seedOnly: bool = False
    updatedAt: Optional[int] = None


class BatchProjectReq(ProjectUpsertReq):
    # Report invalid legacy names per project without rejecting the entire batch.
    name: str


class BatchSyncReq(BaseModel):
    incremental: bool = False
    deletedProjectIds: List[str] = Field(default_factory=list)
    deletedPaletteIds: List[str] = Field(default_factory=list)
    projects: List[BatchProjectReq] = Field(default_factory=list)
    palettes: List[Dict[str, Any]] = Field(default_factory=list)


class PaletteUpsertReq(BaseModel):
    id: str
    name: str = Field(..., min_length=1, max_length=80)
    desc: str = ""
    isBuiltIn: bool = False
    colors: List[Dict[str, Any]] = Field(default_factory=list)


class ShareCreateReq(BaseModel):
    projectId: Optional[str] = None
    snapshot: Dict[str, Any]


# ==================== STARTUP ====================
@app.on_event("startup")
def on_startup() -> None:
    init_db()


# ==================== FRONTEND STATIC ENTRY ====================
@app.get("/", response_class=HTMLResponse)
def serve_index() -> HTMLResponse:
    if not STATIC_INDEX.exists():
        return HTMLResponse("<h1>Jade Bead Studio后端已启动</h1><p>未找到 static/index.html</p>")
    html = STATIC_INDEX.read_text(encoding="utf-8")
    # Inject live backend API base path
    inject = '<script>window.DXJ_API_BASE = "/api";</script>\n</head>'
    if 'window.DXJ_API_BASE = "/api"' not in html:
        html = html.replace("</head>", inject, 1)
    return HTMLResponse(html)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"ok": True, "app": "jade-bead-studio", "db": DB_PATH.name}


# ==================== AUTH ENDPOINTS ====================
@app.post("/api/auth/register")
def register(req: RegisterReq) -> Dict[str, Any]:
    username = req.username.strip()
    if len(username) < 2:
        raise HTTPException(status_code=400, detail="账号名至少 2 个字符")
    nickname = (req.nickname or "").strip() or username
    salt = secrets.token_hex(16)
    pw_hash = hash_password(req.password, salt)
    uid = "u_" + secrets.token_hex(8)
    ts = now_ms()
    default_prefs = {
        "theme": "xuanzhi",
        "beadSizeMm": 2.6,
        "guideInterval": 10,
        "soundOn": False,
        "sealText": "宣姬雅制",
        "sealStyle": "zhuwen",
    }
    try:
        with get_conn() as conn:
            conn.execute(
                """INSERT INTO users (id, username, password_hash, salt, nickname, prefs, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (uid, username, pw_hash, salt, nickname, json.dumps(default_prefs, ensure_ascii=False), ts, ts),
            )
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="该账号名已被注册，请换一个或直接登录")

    token = make_token(uid, username)
    return {
        "token": token,
        "user": {"id": uid, "username": username, "nickname": nickname, "prefs": default_prefs},
    }


@app.post("/api/auth/login")
def login(req: LoginReq) -> Dict[str, Any]:
    username = req.username.strip()
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, username, password_hash, salt, nickname, prefs FROM users WHERE username = ?",
            (username,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="账号或密码错误")
    calc = hash_password(req.password, row["salt"])
    if not hmac.compare_digest(calc, row["password_hash"]):
        raise HTTPException(status_code=401, detail="账号或密码错误")
    token = make_token(row["id"], row["username"])
    return {
        "token": token,
        "user": {
            "id": row["id"],
            "username": row["username"],
            "nickname": row["nickname"],
            "prefs": json.loads(row["prefs"]),
        },
    }


@app.get("/api/auth/me")
def me(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"user": user}


@app.put("/api/user/prefs")
def update_prefs(req: PrefsReq, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    ts = now_ms()
    with get_conn() as conn:
        conn.execute(
            "UPDATE users SET prefs = ?, updated_at = ? WHERE id = ?",
            (json.dumps(req.prefs, ensure_ascii=False), ts, user["id"]),
        )
    return {"ok": True, "prefs": req.prefs}


# ==================== PROJECTS ENDPOINTS ====================
def row_to_project(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "width": row["width"],
        "height": row["height"],
        "paletteId": row["palette_id"],
        "cells": json.loads(row["cells"]),
        "settings": json.loads(row["settings"]),
        "completedColors": json.loads(row["completed_colors"]),
        "isSample": bool(row["is_sample"]),
        "updatedAt": row["updated_at"],
    }


@app.get("/api/projects")
def list_projects(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM projects WHERE user_id = ? AND is_deleted = 0 ORDER BY updated_at DESC",
            (user["id"],),
        ).fetchall()
    return {"projects": [row_to_project(r) for r in rows]}


@app.post("/api/projects")
def upsert_project(req: ProjectUpsertReq, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    if len(req.cells) != req.width * req.height:
        raise HTTPException(status_code=400, detail="网格长度与画布尺寸不匹配")
    pid = req.id or ("proj_" + secrets.token_hex(6))
    ts = req.updatedAt or now_ms()
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO projects (id, user_id, name, width, height, palette_id, cells, settings, completed_colors, is_sample, is_deleted, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
               ON CONFLICT(user_id, id) DO UPDATE SET
                 name = excluded.name,
                 width = excluded.width,
                 height = excluded.height,
                 palette_id = excluded.palette_id,
                 cells = excluded.cells,
                 settings = excluded.settings,
                 completed_colors = excluded.completed_colors,
                 is_deleted = 0,
                 updated_at = excluded.updated_at
               WHERE projects.user_id = excluded.user_id""",
            (
                pid,
                user["id"],
                req.name,
                req.width,
                req.height,
                req.paletteId,
                json.dumps(req.cells, ensure_ascii=False),
                json.dumps(req.settings, ensure_ascii=False),
                json.dumps(req.completedColors, ensure_ascii=False),
                1 if req.isSample else 0,
                ts,
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM projects WHERE id = ? AND user_id = ?", (pid, user["id"])).fetchone()
    if not row:
        raise HTTPException(status_code=403, detail="无权修改该项目")
    return {"project": row_to_project(row)}


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    with get_conn() as conn:
        conn.execute(
            "UPDATE projects SET is_deleted = 1, updated_at = ? WHERE id = ? AND user_id = ?",
            (now_ms(), project_id, user["id"]),
        )
    return {"ok": True}


@app.post("/api/projects/batch-sync")
def batch_sync(req: BatchSyncReq, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    ts = now_ms()
    with get_conn() as conn:
        project_ids = []
        palette_ids = []
        recovered = {}
        rejected = []
        conn.executemany(
            "UPDATE projects SET is_deleted = 1, updated_at = ? WHERE user_id = ? AND id = ?",
            [(ts, user["id"], pid) for pid in req.deletedProjectIds],
        )
        conn.executemany(
            "DELETE FROM palettes WHERE user_id = ? AND id = ? AND is_builtin = 0",
            [(user["id"], pid) for pid in req.deletedPaletteIds],
        )
        for p in req.projects:
            reason = None
            if not p.name.strip() or len(p.name) > 80:
                reason = "画稿名称须为 1 至 80 个字符"
            elif len(p.cells) != p.width * p.height:
                reason = "网格长度与画布尺寸不匹配"
            if reason:
                rejected.append({"id": p.id, "name": p.name, "reason": reason})
                continue
            pid = p.id or ("proj_" + secrets.token_hex(6))
            pts = p.updatedAt or ts
            name = p.name
            deleted = conn.execute(
                "SELECT 1 FROM projects WHERE user_id = ? AND id = ? AND is_deleted = 1",
                (user["id"], pid),
            ).fetchone()
            if deleted:
                if p.seedOnly:
                    continue
                # Retrying a lost response must not create duplicate recovery copies.
                digest = hashlib.sha256(p.model_dump_json().encode()).hexdigest()[:24]
                new_id = "recovered_" + digest
                recovered[pid] = new_id
                pid = new_id
                suffix = "（冲突副本）"
                name = name[:80 - len(suffix)] + suffix
            project_ids.append(pid)
            conn.execute(
                """INSERT INTO projects (id, user_id, name, width, height, palette_id, cells, settings, completed_colors, is_sample, is_deleted, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                   ON CONFLICT(user_id, id) DO UPDATE SET
                     name = excluded.name,
                     width = excluded.width,
                     height = excluded.height,
                     palette_id = excluded.palette_id,
                     cells = excluded.cells,
                     settings = excluded.settings,
                     completed_colors = excluded.completed_colors,
                     updated_at = excluded.updated_at
                   WHERE projects.user_id = excluded.user_id AND excluded.updated_at >= projects.updated_at AND ? = 0""",
                (
                    pid,
                    user["id"],
                    name,
                    p.width,
                    p.height,
                    p.paletteId,
                    json.dumps(p.cells, ensure_ascii=False),
                    json.dumps(p.settings, ensure_ascii=False),
                    json.dumps(p.completedColors, ensure_ascii=False),
                    1 if p.isSample and not deleted else 0,
                    pts,
                    pts,
                    int(p.seedOnly),
                ),
            )
        for pal in req.palettes:
            pal_id = pal.get("id")
            if not pal_id:
                raise HTTPException(status_code=400, detail="缺少色卡 ID")
            palette_ids.append(f"{user['id']}__{pal_id}" if pal.get("isBuiltIn") else pal_id)
            conn.execute(
                """INSERT INTO palettes (id, user_id, name, description, is_builtin, colors, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, id) DO UPDATE SET
                     name = excluded.name,
                     description = excluded.description,
                     colors = excluded.colors,
                     updated_at = excluded.updated_at
                   WHERE palettes.user_id = excluded.user_id""",
                (
                    palette_ids[-1],
                    user["id"],
                    pal.get("name", "自定义色卡"),
                    pal.get("desc", ""),
                    1 if pal.get("isBuiltIn") else 0,
                    json.dumps(pal.get("colors", []), ensure_ascii=False),
                    ts,
                ),
            )
        def read_rows(table, ids):
            query = f"SELECT * FROM {table} WHERE user_id = ?"
            args = [user["id"]]
            if table == "projects":
                query += " AND is_deleted = 0"
            if req.incremental:
                if not ids:
                    return []
                query += " AND id IN (" + ",".join("?" for _ in ids) + ")"
                args.extend(ids)
            return conn.execute(query + " ORDER BY updated_at DESC", args).fetchall()

        p_rows = read_rows("projects", project_ids)
        pal_rows = read_rows("palettes", palette_ids)

    return {
        "incremental": req.incremental,
        "recoveredProjects": recovered,
        "rejectedProjects": rejected,
        "projects": [row_to_project(r) for r in p_rows],
        "palettes": [
            {
                "id": r["id"].split("__", 1)[1] if "__" in r["id"] and r["is_builtin"] else r["id"],
                "name": r["name"],
                "desc": r["description"],
                "isBuiltIn": bool(r["is_builtin"]),
                "colors": json.loads(r["colors"]),
            }
            for r in pal_rows
        ],
    }


# ==================== PALETTES ENDPOINTS ====================
@app.get("/api/palettes")
def list_palettes(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM palettes WHERE user_id = ? ORDER BY updated_at DESC", (user["id"],)).fetchall()
    return {
        "palettes": [
            {
                "id": r["id"].split("__", 1)[1] if "__" in r["id"] and r["is_builtin"] else r["id"],
                "name": r["name"],
                "desc": r["description"],
                "isBuiltIn": bool(r["is_builtin"]),
                "colors": json.loads(r["colors"]),
            }
            for r in rows
        ]
    }


@app.post("/api/palettes")
def upsert_palette(req: PaletteUpsertReq, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    store_id = f"{user['id']}__{req.id}" if req.isBuiltIn else req.id
    ts = now_ms()
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO palettes (id, user_id, name, description, is_builtin, colors, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id, id) DO UPDATE SET
                 name = excluded.name,
                 description = excluded.description,
                 colors = excluded.colors,
                 updated_at = excluded.updated_at
               WHERE palettes.user_id = excluded.user_id""",
            (
                store_id,
                user["id"],
                req.name,
                req.desc,
                1 if req.isBuiltIn else 0,
                json.dumps(req.colors, ensure_ascii=False),
                ts,
            ),
        )
    return {"ok": True, "id": req.id}


@app.delete("/api/palettes/{palette_id}")
def delete_palette(palette_id: str, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    with get_conn() as conn:
        conn.execute("DELETE FROM palettes WHERE id = ? AND user_id = ?", (palette_id, user["id"]))
    return {"ok": True}


# ==================== SHARES ENDPOINTS ====================
def gen_share_code(length: int = 10) -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))


@app.post("/api/shares")
def create_share(req: ShareCreateReq, user: Optional[Dict[str, Any]] = Depends(get_optional_user)) -> Dict[str, Any]:
    code = gen_share_code(10)
    ts = now_ms()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO shares (code, project_id, owner_id, snapshot, view_count, fork_count, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)",
            (
                code,
                req.projectId,
                user["id"] if user else None,
                json.dumps(req.snapshot, ensure_ascii=False),
                ts,
            ),
        )
    return {"code": code, "shareUrl": f"/?sharecode={code}"}


@app.get("/api/shares/{code}")
def get_share(code: str) -> Dict[str, Any]:
    clean = code.strip().upper()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM shares WHERE code = ?", (clean,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="找不到该分享码对应的图纸")
        conn.execute("UPDATE shares SET view_count = view_count + 1 WHERE code = ?", (clean,))
    return {
        "code": row["code"],
        "snapshot": json.loads(row["snapshot"]),
        "viewCount": row["view_count"] + 1,
        "forkCount": row["fork_count"],
        "createdAt": row["created_at"],
    }


@app.post("/api/shares/{code}/fork")
def fork_share(code: str) -> Dict[str, Any]:
    clean = code.strip().upper()
    with get_conn() as conn:
        row = conn.execute("SELECT code FROM shares WHERE code = ?", (clean,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="分享码不存在")
        conn.execute("UPDATE shares SET fork_count = fork_count + 1 WHERE code = ?", (clean,))
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    init_db()
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
