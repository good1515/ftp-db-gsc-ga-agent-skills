"""離線測試安裝前的環境檢查，不實際變更系統工具。"""

import importlib.util
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "skills/skill-installer/scripts/install-project-skills.py"
SPEC = importlib.util.spec_from_file_location("installer", SCRIPT)
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


@unittest.skipUnless(os.name == "nt", "僅適用於 Windows 的安裝路徑")
class WindowsPathTest(unittest.TestCase):
    def test_new_programs_are_visible_in_current_process(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            node = root / "nodejs/node.exe"
            npm = root / "nodejs/npm.cmd"
            git = root / "Programs/Git/cmd/git.exe"
            for tool in (node, npm, git):
                tool.parent.mkdir(parents=True, exist_ok=True)
                tool.touch()
            with patch.dict(os.environ, PATH="", ProgramW6432=tmp, ProgramFiles=tmp, LOCALAPPDATA=tmp):
                installer.refresh_windows_path(["node", "git"])
                self.assertEqual(installer.find_tool("node"), str(node))
                self.assertEqual(installer.find_tool("npm"), str(npm))
                self.assertEqual(installer.find_tool("git"), str(git))


class InstallerToolsTest(unittest.TestCase):
    def setUp(self):
        self.output = self.mock(patch("sys.stdout", new_callable=io.StringIO))
        self.stdin = self.mock(patch("sys.stdin"))
        self.stdin.isatty.return_value = False
        self.mock(patch.object(sys, "platform", "win32"))
        self.mock(patch.object(installer, "refresh_windows_path"))
        self.versions = {"node": "v18.0.0", "git": "git version 2.39.2.windows.1"}
        self.mock(patch.object(installer, "find_tool", side_effect=self.find_tool))
        self.run_command = self.mock(patch.object(subprocess, "run", side_effect=self.run_tool))
        self.download = self.mock(patch.object(installer, "download_repository"))
        self.commands = []

    def mock(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def find_tool(self, name):
        return name if name in self.versions or name == "winget" else None

    def run_tool(self, command, **kwargs):
        name = command[0]
        if name == "winget":
            self.commands.append(command)
            self.versions.update(node="v24.0.0", git="git version 2.47.0")
            return subprocess.CompletedProcess(command, 0)
        self.assertEqual(command[1:], ["--version"])
        version = self.versions[name]
        if isinstance(version, Exception):
            raise version
        return subprocess.CompletedProcess(command, 0, stdout=version + "\n")

    def test_minimum_version_and_existing_git(self):
        self.assertTrue(installer.ensure_tools(True, False))
        self.assertEqual(self.commands, [])

    def test_missing_tools_block_download_without_consent(self):
        self.versions.clear()
        with patch.object(sys, "argv", ["installer", "--url", "https://github.com/example/repo"]):
            self.assertEqual(installer.main(), 1)
        self.download.assert_not_called()
        self.assertEqual(self.commands, [])
        self.assertIn("OpenJS.NodeJS.LTS", self.output.getvalue())
        self.assertIn("Git.Git", self.output.getvalue())

    def test_check_only_never_installs_or_prompts(self):
        self.stdin.isatty.return_value = True
        self.versions["node"] = "v17.9.1"
        with patch.object(sys, "argv", ["installer", "--check-env"]), patch("builtins.input") as prompt:
            self.assertEqual(installer.main(), 1)
            prompt.assert_not_called()
        self.download.assert_not_called()
        self.assertEqual(self.commands, [])

    def test_upgrade_old_node_only_then_continue(self):
        self.versions["node"] = "v16.20.2"
        args = ["installer", "--url", "https://github.com/example/repo", "--install-tools"]
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            source = project / "example"
            source.mkdir()
            (source / "SKILL.md").write_text("name: sample\n", encoding="utf-8")
            self.download.return_value = source
            with patch.object(Path, "cwd", return_value=project), patch.object(sys, "argv", args):
                self.assertEqual(installer.main(), 0)
            for destination in ("skills", ".claude/skills"):
                self.assertTrue((project / destination / "sample/SKILL.md").is_file())
        self.assertEqual(len(self.commands), 1)
        self.assertIn("OpenJS.NodeJS.LTS", self.commands[0])
        self.assertIn("v24.0.0", self.output.getvalue())

    def test_interactive_git_install_requires_confirmation(self):
        del self.versions["git"]
        self.stdin.isatty.return_value = True
        with patch("builtins.input", side_effect=["", "y"]):
            self.assertFalse(installer.ensure_tools(False, False))
            self.assertEqual(self.commands, [])
            self.assertTrue(installer.ensure_tools(False, False))
        self.assertEqual(len(self.commands), 1)
        self.assertIn("Git.Git", self.commands[0])

    def test_broken_version_commands(self):
        self.versions.update(node="unknown", git=subprocess.TimeoutExpired("git", 10))
        self.assertEqual(installer.check_tools(), ["node", "git"])

    def test_recheck_even_after_package_manager_success_or_failure(self):
        self.versions.clear()
        for result in (None, subprocess.CalledProcessError(1, "winget")):
            self.run_command.side_effect = [result, result]
            self.assertFalse(installer.ensure_tools(True, False))
            self.assertIn("https://nodejs.org", self.output.getvalue())
            self.assertIn("https://git-scm.com", self.output.getvalue())

    def test_no_package_manager(self):
        self.versions.clear()
        with patch.object(installer, "find_tool", return_value=None):
            self.assertFalse(installer.ensure_tools(True, False))
        self.run_command.assert_not_called()

    def test_macos_and_linux_packages(self):
        with patch.object(sys, "platform", "darwin"), patch.object(installer, "find_tool", return_value="brew"):
            self.assertEqual(installer.tool_install_commands(["git"]), [["brew", "install", "git"]])
        with patch.object(sys, "platform", "linux"), patch("os.access", return_value=True), \
                patch("os.geteuid", return_value=0, create=True):
            self.assertEqual(installer.tool_install_commands(["node"]), [
                ["/usr/bin/apt-get", "install", "-y", "nodejs", "npm"]
            ])


if __name__ == "__main__":
    unittest.main()
