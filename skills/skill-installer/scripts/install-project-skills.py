#!/usr/bin/env python3
"""將 GitHub Repository 內的 Agent Skills 安裝到目前專案。"""

from __future__ import annotations

import argparse
from fnmatch import fnmatchcase
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import zipfile


SKILL_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
EXCLUDED_DIRS = {".git", "node_modules", "__pycache__", ".venv", "dist", "build"}
ENV_IGNORE_PATTERNS = {".env", "/.env", "**/.env", ".env*", "/.env*"}
TOOL_DOWNLOADS = {
    "node": "Node.js 18 以上（建議 LTS） https://nodejs.org/en/download",
    "git": "Git https://git-scm.com/downloads",
}


def find_tool(name: str) -> str | None:
    """僅使用專案外的絕對路徑，也排除連回專案內的工具。"""
    project = Path.cwd().resolve()
    if os.name == "nt":
        name += ".cmd" if name == "npm" else ".exe"
    for folder in os.get_exec_path():
        directory = Path(folder.strip('"'))
        candidate = directory / name
        if not directory.is_absolute() or not candidate.is_file() or not os.access(candidate, os.X_OK):
            continue
        if project in candidate.parents or project in candidate.resolve().parents:
            continue
        return str(candidate)
    return None


def check_tools() -> list[str]:
    """逐一實測版本，同時列出所有缺少、無法執行或版本過舊的工具。"""
    missing = []
    for name, label, pattern in (
        ("node", "Node.js", r"v?(\d+)\.\d+\.\d+(?:[-+][\w.+-]+)?"),
        ("git", "Git", r"git version (\d+\.\d+.*)"),
    ):
        executable = find_tool(name)
        if not executable:
            print(f"{label}：找不到指令，請確認是否已安裝並加入 PATH。")
        else:
            try:
                result = subprocess.run(
                    [executable, "--version"], capture_output=True, text=True,
                    encoding="utf-8", errors="replace", timeout=10, check=True,
                )
                version = result.stdout.strip()
                match = re.fullmatch(pattern, version)
                if not match:
                    print(f"{label}：無法辨識版本。")
                elif name == "node" and int(match.group(1)) < 18:
                    print(f"Node.js：{version}，需升級至 18 以上。")
                else:
                    print(f"{label}：{match.group(1) if name == 'git' else version}（符合需求）")
                    continue
            except (OSError, subprocess.SubprocessError):
                print(f"{label}：無法執行版本檢查。")
        missing.append(name)
    return missing


def tool_install_commands(missing: list[str]) -> list[list[str]]:
    """依平台產生安裝指令，僅處理未通過檢查的工具。"""
    if sys.platform == "win32":
        winget = find_tool("winget")
        if winget:
            ids = {"node": "OpenJS.NodeJS.LTS", "git": "Git.Git"}
            return [[winget, "install", "--id", ids[name], "--exact", "--source", "winget"]
                    for name in missing]
    elif sys.platform == "darwin":
        brew = find_tool("brew")
        if brew:
            return [[brew, "install", *missing]]
    elif sys.platform.startswith("linux"):
        for manager in ("/usr/bin/apt-get", "/usr/bin/dnf"):
            if not os.access(manager, os.X_OK):
                continue
            prefix = []
            if os.geteuid() != 0:
                if not os.access("/usr/bin/sudo", os.X_OK):
                    return []
                prefix = ["/usr/bin/sudo"]
                if not sys.stdin or not sys.stdin.isatty():
                    prefix.append("-n")
            packages = ["nodejs", "npm"] if "node" in missing else []
            if "git" in missing:
                packages.append("git")
            return [[*prefix, manager, "install", "-y", *packages]]
    return []


def refresh_windows_path(missing: list[str]) -> None:
    """讓本次安裝程序能找到剛安裝的工具，不改寫系統或使用者的 PATH。"""
    for key in ("ProgramW6432", "ProgramFiles", "LOCALAPPDATA"):
        root = os.environ.get(key)
        if not root:
            continue
        base = Path(root) / "Programs" if key == "LOCALAPPDATA" else Path(root)
        for name in missing:
            folder = base / ("nodejs" if name == "node" else "Git/cmd")
            if (folder / f"{name}.exe").is_file() and not find_tool(name):
                os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + str(folder)


def ensure_tools(install_tools: bool, check_only: bool) -> bool:
    missing = check_tools()
    if not missing:
        return True

    commands = tool_install_commands(missing)
    if commands:
        print("可使用下列指令安裝或升級所需工具：")
        for command in commands:
            print("  " + " ".join(command))
        if not check_only and not install_tools and sys.stdin and sys.stdin.isatty():
            try:
                install_tools = input("現在協助安裝或升級嗎？[y/N] ").strip().lower() in ("y", "yes", "是")
            except EOFError:
                install_tools = False
        if install_tools and not check_only:
            for command in commands:
                try:
                    subprocess.run(command, check=True)
                except (OSError, subprocess.CalledProcessError) as exc:
                    print(f"安裝指令執行失敗：{exc}")
            if sys.platform == "win32":
                refresh_windows_path(missing)
            print("重新檢查安裝環境：")
            missing = check_tools()
            if not missing:
                return True
        else:
            print("如同意安裝，可在原安裝指令加上 --install-tools。")

    print("環境檢查未通過，尚未下載或寫入專案。請確認 PATH 或使用官方安裝程式：")
    for name in missing:
        print(f"- {TOOL_DOWNLOADS[name]}")
    print("安裝後請重新開啟終端機或 AI 工具，再執行安裝。")
    return False


def parse_github_url(url: str, ref: str) -> tuple[str, str, str]:
    """解析 GitHub Repository 網址（支援結尾帶有 .git 或 /）。"""
    parsed = urllib.parse.urlparse(url.strip())
    if parsed.scheme != "https" or parsed.netloc.lower() != "github.com":
        raise ValueError("只接受 https://github.com/<owner>/<repo> 格式的網址。")
    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) != 2:
        raise ValueError("GitHub 網址必須指向 Repository 根目錄。")
    owner, repo = parts[0], parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]
    if not owner or not repo:
        raise ValueError("GitHub 網址必須包含有效的 owner 與 repository 名稱。")
    return owner, repo, ref


def safe_extract(zip_path: Path, destination: Path) -> Path:
    """安全解壓縮 GitHub Repository 壓縮檔，防止路徑穿越攻擊。"""
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        root = destination.resolve()
        for member in archive.infolist():
            target = (destination / member.filename).resolve()
            if target != root and root not in target.parents:
                raise ValueError("下載的壓縮檔包含不安全的路徑。")
        archive.extractall(destination)
        top_levels = {member.filename.split("/", 1)[0] for member in archive.infolist() if member.filename}
    if len(top_levels) != 1:
        raise ValueError("GitHub Repository 壓縮檔結構不符合預期。")
    return destination / next(iter(top_levels))


def download_repository(owner: str, repo: str, ref: str, temporary: Path) -> Path:
    """從 GitHub 下載指定 ref 的 Repository 壓縮檔並解壓到暫存目錄。"""
    url = f"https://codeload.github.com/{owner}/{repo}/zip/{urllib.parse.quote(ref)}"
    zip_path = temporary / "repository.zip"
    request = urllib.request.Request(url, headers={"User-Agent": "project-skill-installer"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response, zip_path.open("wb") as output:
            shutil.copyfileobj(response, output)
    except Exception as exc:
        raise RuntimeError(f"下載 GitHub Repository 失敗：{exc}") from exc
    return safe_extract(zip_path, temporary / "repository")


def discover_skills(repository: Path) -> list[Path]:
    """探索 Repository 內所有包含 SKILL.md 的 skill 目錄。"""
    root_skill = repository / "SKILL.md"
    if root_skill.is_file():
        return [repository]

    found: list[Path] = []
    for current, directories, files in os.walk(repository):
        directories[:] = [directory for directory in directories if directory not in EXCLUDED_DIRS]
        if "SKILL.md" in files:
            found.append(Path(current))
    return sorted(found)


def skill_name(skill_directory: Path) -> str:
    """讀取並驗證 SKILL.md frontmatter 中的 skill 名稱。"""
    frontmatter = skill_directory.joinpath("SKILL.md").read_text(encoding="utf-8-sig")[:4000]
    if frontmatter.startswith("---\n"):
        frontmatter = frontmatter[4:].split("\n---", 1)[0]
    match = re.search(r"^name:[ \t]*(.*)$", frontmatter, re.MULTILINE)
    name = re.split(r"\s+#", match.group(1), maxsplit=1)[0].strip() if match else skill_directory.name
    if len(name) >= 2 and name[0] in ("'", '"') and name[-1] == name[0]:
        name = name[1:-1]
    if not SKILL_NAME_RE.fullmatch(name):
        raise ValueError(f"Skill 名稱不符合規範：{name}")
    return name


def install(repository: Path, destination: Path) -> tuple[list[tuple[str, Path]], list[str], list[tuple[str, Path]]]:
    """將探索到的 skills 安裝到目標平台目錄，跳過已存在的同名目錄。"""
    skills = discover_skills(repository)
    if not skills:
        raise ValueError("Repository 內找不到 SKILL.md。")

    named_skills = [(skill_name(source), source) for source in skills]
    destination.mkdir(parents=True, exist_ok=True)
    installed: list[tuple[str, Path]] = []
    skipped: list[str] = []
    present_targets: list[tuple[str, Path]] = []
    for name, source in named_skills:
        target = destination / name
        if target.exists():
            skipped.append(f"{name}（目標已存在：{target}）")
            present_targets.append((name, target))
            continue
        shutil.copytree(source, target, ignore=ignore_local_files)
        installed.append((name, target))
        present_targets.append((name, target))
    return installed, skipped, present_targets


def ignore_local_files(_folder: str, names: list[str]) -> set[str]:
    """單一技能的來源也可能是整個儲存庫，保留設定範例，排除本機設定。"""
    return {name for name in names if name.lower() in {".git", "__pycache__", "desktop.ini", ".env"}
            or (name.lower().startswith(".env.") and name.lower() != ".env.example")}


def prepare_project_env(repository: Path, project_root: Path) -> list[str]:
    """保留既有範例與設定檔，僅在缺少時安全補上 .env.example 與待填寫的 .env。"""
    messages: list[str] = []
    source_example = repository / ".env.example"
    project_example = project_root / ".env.example"
    project_env = project_root / ".env"

    if not project_example.exists() and source_example.is_file():
        shutil.copyfile(source_example, project_example)
        messages.append(f"已補上設定範例：{project_example}")
    elif project_example.exists():
        messages.append(f"設定範例已存在，未覆蓋：{project_example}")

    if not project_env.exists() and project_example.is_file():
        shutil.copyfile(project_example, project_env)
        messages.append(f"已建立待填寫設定檔：{project_env}")
    elif project_env.exists():
        messages.append(f"設定檔已存在，未覆蓋：{project_env}")
    else:
        messages.append("找不到 .env.example，因此未建立 .env。")

    if (repository / "skills/git-manager/SKILL.md").is_file():
        defaults = {"GIT_REMOTE_URL": "", "GIT_REMOTE_NAME": "origin", "GIT_BRANCH": "",
                    "GIT_USERNAME": "", "GIT_PASSWORD": "''", "GIT_AUTHOR_NAME": "", "GIT_AUTHOR_EMAIL": ""}
        for target in (project_example, project_env):
            if not target.is_file() or target.is_symlink():
                continue
            raw = target.read_bytes()
            keys = set(re.findall(r"(?m)^[ \t]*(?:export[ \t]+)?(\w+)[ \t]*=", raw.decode("utf-8-sig")))
            missing = [f"{k}={v}" for k, v in defaults.items() if k not in keys]
            if missing:
                newline = "\r\n" if b"\r\n" in raw else "\n"
                with target.open("ab") as output:
                    output.write((newline + "# Git" + newline + newline.join(missing) + newline).encode())
                messages.append(f"已補上 {len(missing)} 個 Git 欄位：{target.name}")
    return messages


def ensure_gitignore_env(project_root: Path) -> str:
    """檢查專案根目錄 .gitignore 是否排除 .env，若尚未排除則安全附加 /.env。"""
    gitignore_path = project_root / ".gitignore"
    if not gitignore_path.exists():
        gitignore_path.write_bytes(b"/.env\n")
        return f"已建立 .gitignore 並排除 /.env：{gitignore_path}"

    raw_bytes = gitignore_path.read_bytes()
    newline = "\r\n" if b"\r\n" in raw_bytes else "\n"
    content = raw_bytes.decode("utf-8-sig")
    for line in reversed(content.splitlines()):
        stripped = line.rstrip(" ")
        if not stripped or stripped.startswith("#"):
            continue
        # 後面的反向規則可能讓 .env 重新納入追蹤。
        if stripped.startswith("!") and fnmatchcase(".env", stripped[1:].lstrip("/").split("**/")[-1]):
            break
        if stripped in ENV_IGNORE_PATTERNS:
            return f".gitignore 已排除 .env，未修改：{gitignore_path}"

    prefix = ""
    if content and not content.endswith(("\n", "\r")):
        prefix = newline
    with gitignore_path.open("ab") as output:
        output.write(f"{prefix}/.env{newline}".encode("utf-8"))
    return f"已在 .gitignore 尾端安全補上 /.env：{gitignore_path}"


def handle_skill_dependencies(
    results: list[tuple[str, Path, list[tuple[str, Path]], list[str], list[tuple[str, Path]]]],
    install_deps: bool,
) -> tuple[list[str], bool]:
    """檢查已安裝 skill 是否缺少 Node 依賴；帶 --install-deps 時自動執行 npm install。"""
    messages: list[str] = []
    has_error = False
    npm_cmd = find_tool("npm")

    for platform, _destination, _installed, _skipped, present_targets in results:
        for name, target in present_targets:
            scripts_dir = target / "scripts"
            package_json = scripts_dir / "package.json"
            node_modules = scripts_dir / "node_modules"
            if not package_json.is_file():
                continue
            try:
                package = json.loads(package_json.read_text(encoding="utf-8-sig"))
                dependencies = package.get("dependencies", {}) if isinstance(package, dict) else None
                if not isinstance(dependencies, dict) or any(
                    not re.fullmatch(r"(?:@[\w.-]+/)?[\w~-][\w.~-]*", dep) for dep in dependencies
                ):
                    raise ValueError
            except (ValueError, OSError):
                has_error = True
                messages.append(f"[{platform}] {name} 無法讀取有效的依賴設定：{package_json}")
                continue
            manifests = [node_modules / dep / "package.json" for dep in dependencies]
            if all(path.is_file() for path in manifests):
                continue

            if not install_deps:
                messages.append(
                    f"[{platform}] {name} 缺少 Node 依賴（{scripts_dir}）；"
                    "請加上 --install-deps 重新執行，或在該目錄執行 npm install --no-audit --no-fund --omit=dev。"
                )
                continue

            if not npm_cmd:
                has_error = True
                messages.append(
                    f"[{platform}] 無法為 {name} 安裝 Node 依賴：系統找不到 npm 指令，請先安裝 Node.js。"
                )
                continue

            try:
                completed = subprocess.run(
                    [npm_cmd, "install", "--no-audit", "--no-fund", "--omit=dev"],
                    cwd=str(scripts_dir), capture_output=True, check=False,
                )
            except OSError:
                has_error = True
                messages.append(f"[{platform}] {name} 無法執行 npm，請確認安裝路徑與執行權限。")
                continue
            if completed.returncode == 0 and all(path.is_file() for path in manifests):
                messages.append(f"[{platform}] 已安裝 {name} 的 Node 依賴：{node_modules}")
            else:
                has_error = True
                summary = f"結束碼 {completed.returncode}" if completed.returncode else "安裝後仍有缺少的套件"
                messages.append(f"[{platform}] 安裝 {name} Node 依賴失敗（{scripts_dir}）：{summary}")

    return messages, has_error


def main() -> int:
    parser = argparse.ArgumentParser(
        description="將 GitHub Repository 內的 skills 安裝到 Codex、Claude Code、Antigravity 或多平台的目前專案。"
    )
    parser.add_argument("--url", help="GitHub Repository URL")
    tools = parser.add_mutually_exclusive_group()
    tools.add_argument("--check-env", action="store_true", help="只檢查 Node.js 18 以上與 Git，不安裝或下載")
    tools.add_argument("--install-tools", action="store_true", help="同意安裝缺少的 Node.js、Git 或升級過舊的 Node.js（Linux 安裝 Node.js 時含 npm）")
    parser.add_argument("--ref", default="main", help="Git ref，預設為 main")
    parser.add_argument(
        "--platform",
        choices=["codex", "claude", "antigravity", "both", "all"],
        default="both",
        help="安裝平台：codex、claude、antigravity、both（預設，Codex + Claude Code）或 all（三平台）",
    )
    parser.add_argument("--dest", help="Codex 目的地，預設為目前目錄的 skills")
    parser.add_argument("--claude-dest", help="Claude Code 目的地，預設為目前目錄的 .claude/skills")
    parser.add_argument("--antigravity-dest", help="Antigravity 目的地，預設為目前目錄的 .agents/skills")
    parser.add_argument(
        "--install-deps",
        action="store_true",
        help="若已安裝 skill 缺少正式環境的 Node 依賴，自動執行 npm install --no-audit --no-fund --omit=dev",
    )
    args = parser.parse_args()

    try:
        if args.check_env:
            return 0 if ensure_tools(install_tools=False, check_only=True) else 1
        if not args.url:
            parser.error("請提供 --url，或使用 --check-env 單獨檢查環境。")
        owner, repo, ref = parse_github_url(args.url, args.ref)
        if not ensure_tools(args.install_tools, check_only=False):
            return 1
        project_root = Path.cwd().resolve()
        destinations: list[tuple[str, Path]] = []
        if args.platform in ("codex", "both", "all"):
            destinations.append(("Codex", Path(args.dest).resolve() if args.dest else project_root / "skills"))
        if args.platform in ("claude", "both", "all"):
            destinations.append(
                ("Claude Code", Path(args.claude_dest).resolve() if args.claude_dest else project_root / ".claude" / "skills")
            )
        if args.platform in ("antigravity", "all"):
            destinations.append(
                ("Antigravity", Path(args.antigravity_dest).resolve() if args.antigravity_dest else project_root / ".agents" / "skills")
            )

        with tempfile.TemporaryDirectory(prefix="project-skill-installer-") as temporary_name:
            repository = download_repository(owner, repo, ref, Path(temporary_name))
            results = [(platform, destination, *install(repository, destination)) for platform, destination in destinations]
            gitignore_message = ensure_gitignore_env(project_root)
            env_messages = prepare_project_env(repository, project_root)
    except (OSError, ValueError, RuntimeError, zipfile.BadZipFile) as exc:
        print(f"安裝失敗：{exc}")
        return 1

    dep_messages, dep_has_error = handle_skill_dependencies(results, args.install_deps)

    for platform, destination, installed, skipped, _present in results:
        print(f"{platform} 安裝目的地：{destination}")
        if installed:
            print("已安裝：")
            for name, target in installed:
                print(f"- {name}: {target}")
        else:
            print("沒有新增 skill。")
        if skipped:
            print("已跳過：")
            for item in skipped:
                print(f"- {item}")

    if dep_messages:
        print("Node 依賴檢查：")
        for message in dep_messages:
            print(f"- {message}")

    env_path = project_root / ".env"
    print("設定檔與忽略規則處理：")
    for message in env_messages:
        print(f"- {message}")
    print(f"- {gitignore_message}")
    print(f"目前專案根目錄：{project_root}")
    print(f"請立即編輯完整設定檔路徑：{env_path}")
    print("請填入 FTP 設定：FTP_HOST、FTP_USER、FTP_PASSWORD、FTP_PORT、FTP_SECURE、FTP_REMOTE_DIR、FTP_IGNORE。")
    print(
        "請填入 Git 設定：GIT_REMOTE_URL、GIT_REMOTE_NAME、GIT_BRANCH、GIT_USERNAME、GIT_PASSWORD、"
        "GIT_AUTHOR_NAME、GIT_AUTHOR_EMAIL。"
    )
    print(
        "請填入資料庫設定（多環境）：DB_MAIN_HOST、DB_MAIN_PORT、DB_MAIN_USER、DB_MAIN_PASS、DB_MAIN_NAME、"
        "DB_TEST_*、DB_DEV_*、DB_ACTIVE_ENV；或單環境：DB_HOST、DB_PORT、DB_USER、DB_PASS、DB_NAME。"
    )
    print("Git 設定：GIT_REMOTE_URL（HTTPS）、GIT_USERNAME、GIT_PASSWORD（密碼或 PAT）。")
    print("請勿在對話中貼出帳號密碼、Token 或其他敏感設定。")
    print("設定完成後，再確認各 skill 的 SKILL.md 與 agents/openai.yaml。")
    return 1 if dep_has_error else 0


if __name__ == "__main__":
    raise SystemExit(main())
