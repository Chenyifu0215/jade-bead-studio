"""Run with python -m unittest discover -s tests."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


def project(name, **extra):
    return dict(id="sample_qinghua", name=name, width=4, height=4,
                cells=["gf_01"] * 16, paletteId="custom", isSample=True, **extra)


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        db = patch.object(server, "DB_PATH", Path(temp.name) / "test.db")
        db.start()
        self.addCleanup(db.stop)

    def register(self, username):
        return server.register(server.RegisterReq(username=username, password="test"))["user"]

    def sync(self, user, **body):
        return server.batch_sync(server.BatchSyncReq(**body), user)

    def test_user_scoping_and_incremental_updates(self):
        server.init_db()
        a, b = self.register("alpha"), self.register("beta")
        for u in (a, b):
            name = u["username"]
            res = self.sync(u, projects=[project(name), dict(project("extra"), id="second")],
                            palettes=[dict(id="custom", name=name, colors=[])])
            self.assertEqual(2, len(res["projects"]))
        res = self.sync(a, incremental=True, projects=[project("edit", completedColors={"gf_01": True})])
        self.assertEqual(1, len(res["projects"]))
        self.assertEqual({"gf_01": True}, res["projects"][0]["completedColors"])
        self.assertEqual([], res["palettes"])
        res = self.sync(a, projects=[project("default", seedOnly=True)])
        self.assertIn("edit", [p["name"] for p in res["projects"]])
        self.sync(a, incremental=True, deletedProjectIds=["sample_qinghua"], deletedPaletteIds=["custom"])
        self.assertEqual(1, len(self.sync(a)["projects"]))
        self.assertEqual([], self.sync(a)["palettes"])
        self.assertEqual("beta", self.sync(b)["palettes"][0]["name"])
        self.assertIn("beta", [p["name"] for p in self.sync(b)["projects"]])

    def test_legacy_migration_and_restart(self):
        legacy = server.SCHEMA_PATH.read_text().replace("PRIMARY KEY (user_id, id)", "PRIMARY KEY (id)")
        with sqlite3.connect(server.DB_PATH) as conn:
            conn.executescript(legacy)
        u = self.register("legacy")
        with sqlite3.connect(server.DB_PATH) as conn:
            conn.execute("INSERT INTO projects (id,user_id,name,width,height,palette_id,cells,created_at,updated_at)"
                         " VALUES ('sample_qinghua', ?, 'original',4,4,'custom',?,1,2)",
                         (u["id"], json.dumps([None] * 16)))
            conn.execute("INSERT INTO palettes(id,user_id,name,updated_at) VALUES('custom',?,'kept',1)", (u["id"],))
        server.init_db()
        server.init_db()
        backups = list(server.DB_PATH.parent.glob("*.bak"))
        self.assertEqual(len(backups), 1)
        with sqlite3.connect(backups[0]) as backup:
            self.assertEqual("original", backup.execute("SELECT name FROM projects").fetchone()[0])
        self.sync(self.register("new"), projects=[project("other")])
        self.assertEqual("original", self.sync(u)["projects"][0]["name"])
        self.assertEqual("kept", self.sync(u)["palettes"][0]["name"])
        with sqlite3.connect(server.DB_PATH) as conn:
            self.assertEqual([], conn.execute("PRAGMA foreign_key_check").fetchall())
            self.assertIn("idx_projects_user_updated", [r[1] for r in conn.execute("PRAGMA index_list(projects)")])

    def test_name_rejection_does_not_block_valid_rows(self):
        server.init_db()
        u = self.register("names")
        invalid = dict(project("画" * 81), id="too-long")
        res = self.sync(u, incremental=True, projects=[invalid, project("画" * 80)])
        self.assertEqual(["too-long"], [r["id"] for r in res["rejectedProjects"]])
        self.assertEqual(["sample_qinghua"], [r["id"] for r in res["projects"]])
        self.assertEqual(1, len(self.sync(u)["projects"]))
        fixed = self.sync(u, projects=[dict(invalid, name="corrected")])
        self.assertEqual([], fixed["rejectedProjects"])
        self.assertEqual(2, len(fixed["projects"]))

    def test_cloud_deletion_keeps_new_edits_as_one_copy_across_retries(self):
        server.init_db()
        u = self.register("conflict")
        p = project("画" * 80, updatedAt=123)
        self.sync(u, projects=[p])
        self.sync(u, deletedProjectIds=[p["id"]])
        seeds = self.sync(u, projects=[dict(p, seedOnly=True)])
        self.assertEqual([], seeds["projects"])
        changed = dict(p, cells=["gf_07"] * 16, updatedAt=456)
        once = self.sync(u, incremental=True, projects=[changed])
        twice = self.sync(u, incremental=True, projects=[changed])
        self.assertEqual(once, twice)
        recovered = once["recoveredProjects"][p["id"]]
        self.assertNotEqual(p["id"], recovered)
        rows = self.sync(u)["projects"]
        self.assertEqual([recovered], [row["id"] for row in rows])
        self.assertEqual(changed["cells"], rows[0]["cells"])
        self.assertFalse(rows[0]["isSample"])
        self.assertTrue(rows[0]["name"].endswith("（冲突副本）"))
        self.assertLessEqual(len(rows[0]["name"]), 80)
        with sqlite3.connect(server.DB_PATH) as conn:
            deleted, cells = conn.execute("SELECT is_deleted, cells FROM projects WHERE id = ?", (p["id"],)).fetchone()
            self.assertEqual((1, p["cells"]), (deleted, json.loads(cells)))
