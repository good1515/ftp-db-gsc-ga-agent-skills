"""離線驗證技能整合，所有測試設定與暫存專案都使用合成資料。"""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile


ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / "skills"
SPEC = importlib.util.spec_from_file_location(
    "installer", SKILLS / "skill-installer/scripts/install-project-skills.py"
)
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


class SkillTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(("DB_", "FTP_", "GIT_", "NODE_"))}
        self.env.update(PYTHONUTF8="1", GIT_TERMINAL_PROMPT="0")

    def command(self, *args, code=0, data=None):
        result = subprocess.run(args, env=self.env, cwd=self.root, text=True,
                                input=data, capture_output=True, encoding="utf-8", timeout=20)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def test_installer_and_reinstall(self):
        for platform in ("skills", ".claude/skills", ".agents/skills"):
            dest = self.root / platform
            installed, skipped, present = installer.install(SKILLS, dest)
            self.assertFalse(skipped)
            self.assertEqual(len(installed), 7)
            self.assertIn("project-skill-installer", dict(installed))
            self.assertIn("security-assistant", dict(installed))
            result = [(platform, dest, installed, skipped, present)]
            self.assertEqual(installer.handle_skill_dependencies(result, False), ([], False))
            existing = dest / "security-assistant/review.md"
            existing.write_text("local", encoding="utf-8")
            added, skipped, _ = installer.install(SKILLS, dest)
            self.assertFalse(added)
            self.assertEqual(len(skipped), 7)
            self.assertEqual(existing.read_text(encoding="utf-8"), "local")

    def test_missing_package_in_existing_modules(self):
        scripts = self.root / "scripts"
        (scripts / "node_modules").mkdir(parents=True)
        package = scripts / "package.json"
        package.write_text('{"dependencies":{"demo":"1"}}')
        result = [("test", self.root, [], [], [("test", self.root)])]
        messages, error = installer.handle_skill_dependencies(result, False)
        self.assertFalse(error)
        self.assertIn("--install-deps", messages[0])
        with patch.object(installer, "find_tool", return_value="npm"), \
                patch.object(subprocess, "run", side_effect=OSError):
            self.assertTrue(installer.handle_skill_dependencies(result, True)[1])

    def test_unsafe_name_and_local_files(self):
        source = self.root / "source"
        source.mkdir()
        entry = source / "SKILL.md"
        entry.write_text("---\nname: invalid name\n---\n")
        dest = self.root / "dest"
        with self.assertRaises(ValueError):
            installer.install(source, dest)
        entry.write_text("---\nname: 'sample'\n---\n")
        for name in (".env", ".env.local", ".env.example"):
            (source / name).touch()
        installer.install(source, dest)
        self.assertEqual({p.name for p in (dest / "sample").iterdir()}, {".env.example", "SKILL.md"})

    def test_skip_project_tools(self):
        local = self.root / "project/bin"
        outside = self.root / "external"
        name = "node.exe" if os.name == "nt" else "node"
        for folder in (local, outside):
            folder.mkdir(parents=True)
            (folder / name).touch(mode=0o755)
        with patch.object(Path, "cwd", return_value=local.parent), \
                patch.dict(os.environ, PATH=os.pathsep.join(map(str, (local, outside)))):
            self.assertEqual(installer.find_tool("node"), str(outside / name))

    def test_keep_env_and_apply_last_gitignore_rule(self):
        self.command("git", "init", "-q")
        ignore = self.root / ".gitignore"
        ignore.write_bytes(b"/.env\r\n!.env\r\n")
        env = self.root / ".env"
        env.write_bytes(b"DB_NAME=local\r\nGIT_BRANCH=local\r\n")
        for _ in range(2):
            installer.ensure_gitignore_env(self.root)
            installer.prepare_project_env(ROOT, self.root)
        self.command("git", "check-ignore", "-q", "--", ".env")
        self.assertEqual(ignore.read_bytes(), b"/.env\r\n!.env\r\n/.env\r\n")
        self.assertTrue(env.read_bytes().startswith(b"DB_NAME=local\r\nGIT_BRANCH=local\r\n"))
        self.assertEqual(env.read_bytes().count(b"GIT_BRANCH="), 1)

    def test_git_settings_and_guard(self):
        self.command("git", "init", "-q")
        scripts = SKILLS / "git-manager/scripts"
        env = self.root / ".env"
        env.write_text("DB_NAME=local\nGIT_BRANCH= # comment\n")
        self.command("node", scripts / "save-config.cjs", data=json.dumps({
            "GIT_REMOTE_URL": "https://example.invalid/demo/repo",
            "GIT_USERNAME": "demo", "GIT_PASSWORD": "fake #123",
        }))
        self.assertIn("DB_NAME=local", env.read_text())
        code = "const c=require(process.argv[1]).resolveGitConfig(); if(c.branch || c.password!=='fake #123')process.exit(1)"
        self.command("node", "-e", code, scripts / "git-utils.cjs")
        self.command("git", "add", "-f", "--", ".env")
        output = self.command("node", scripts / "git-run.cjs", "commit", "-m", "test", code=1)
        self.assertIn(".env", output)
        self.assertNotIn("fake #123", output)

    def test_ftp_preview(self):
        for name in ("index.php", "doc/notes", "skills/tool", ".env.local", "migrate.php",
                     "tests/test.py", "nested/.git/config", "nested/demo.skill", "nested/page.html"):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.touch()
        for template in (ROOT / ".env.example", SKILLS / "ftp-deploy/assets/.env.example"):
            (self.root / ".env").write_bytes(template.read_bytes())
            log = self.command("node", SKILLS / "ftp-deploy/scripts/deploy.cjs", "--dry-run")
            uploads = [line for line in log.splitlines() if "[Upload]" in line]
            self.assertEqual(len(uploads), 2)
            self.assertIn("index.php", uploads[0])
            self.assertIn("nested/page.html", uploads[1])

    def test_database_targets(self):
        scripts = SKILLS / "mysql-db-manager/scripts"
        mock = self.root / "mock.cjs"
        driver = json.dumps(str(scripts / "node_modules/mysql2/promise.js"))
        mock.write_text("require(" + driver + ").createPool = config => ({"
                        "query: async sql => { if(sql!=='SELECT 1') throw Error('unexpected');"
                        "console.log('probe='+config.database);return [[]]},end:async()=>{}});")
        env = self.root / ".env"
        main = "DB_MAIN_USER=demo\nDB_MAIN_PASS=demo\nDB_MAIN_NAME=prod\n"
        probe = ("node", "--require", mock, scripts / "test-connection.cjs")
        env.write_text(main + "DB_ACTIVE_ENV=test\n")
        self.assertNotIn("probe=", self.command(*probe, code=1))
        self.assertIn("probe=prod", self.command(*probe, "--env", "main"))
        env.write_text(main + "DB_HOST=localhost\nDB_USER=demo\nDB_PASS=demo\nDB_NAME=local\n")
        log = self.command(*probe)
        self.assertIn("probe=local", log)
        self.assertIn("probe=prod", log)
        self.assertNotIn("probe=", self.command(*probe, "--env", " ", code=1))
        query = ("node", "--require", mock, scripts / "execute-query.cjs")
        self.assertIn("probe=local", self.command(*query, "SELECT 1"))
        self.assertIn("--env main", self.command(*query, "UPDATE demo SET flag=1", code=1))

    def test_isolated_staging(self):
        self.env.update(TMPDIR=str(self.root), TEMP=str(self.root), TMP=str(self.root))
        stage = SKILLS / "security-assistant/stage.py"
        folder = Path(self.command(sys.executable, stage).strip())
        self.assertEqual(folder.parent, self.root)
        self.assertEqual({f.name for f in folder.iterdir()}, {"SKILL.md", "review.md", "stage.py"})
        self.command(sys.executable, stage, "--clean", str(folder))
        self.assertFalse(folder.exists())

    def test_skill_archives_match_sources(self):
        for archive in SKILLS.glob("*/*.skill"):
            with zipfile.ZipFile(archive) as package:
                files = {name[2:] if name.startswith("./") else name: name for name in package.namelist()}
                for source in [archive.parent / "SKILL.md", *archive.parent.glob("scripts/*.cjs")]:
                    name = source.relative_to(archive.parent).as_posix()
                    self.assertIn(name, files)
                    self.assertEqual(package.read(files[name]).replace(b"\r\n", b"\n"),
                                     source.read_bytes().replace(b"\r\n", b"\n"), name)
