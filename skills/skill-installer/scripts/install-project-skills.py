#!/usr/bin/env python3
"""將 GitHub Repository 內的 Agent Skills 安裝到目前專案。"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.parse
import urllib.request
import zipfile


SKILL_NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
EXCLUDED_DIRS = {".git", "node_modules", "__pycache__", ".venv", "dist", "build"}
ENV_IGNORE_PATTERNS = {".env", "/.env", "**/.env", ".env*", "/.env*"}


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
    frontmatter = skill_directory.joinpath("SKILL.md").read_text(encoding="utf-8")[:4000]
    match = re.search(r"^name:\s*([a-z0-9][a-z0-9-]*)\s*$", frontmatter, re.MULTILINE)
    name = match.group(1) if match else skill_directory.name
    if not SKILL_NAME_RE.fullmatch(name):
        raise ValueError(f"Skill 名稱不符合規範：{name}")
    return name


def install(repository: Path, destination: Path) -> tuple[list[tuple[str, Path]], list[str], list[tuple[str, Path]]]:
    """將探索到的 skills 安裝到目標平台目錄，跳過已存在的同名目錄。"""
    skills = discover_skills(repository)
    if not skills:
        raise ValueError("Repository 內找不到 SKILL.md。")

    destination.mkdir(parents=True, exist_ok=True)
    installed: list[tuple[str, Path]] = []
    skipped: list[str] = []
    present_targets: list[tuple[str, Path]] = []
    for source in skills:
        name = skill_name(source)
        target = destination / name
        if target.exists():
            skipped.append(f"{name}（目標已存在：{target}）")
            present_targets.append((name, target))
            continue
        shutil.copytree(source, target)
        installed.append((name, target))
        present_targets.append((name, target))
    return installed, skipped, present_targets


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
    content = raw_bytes.decode("utf-8")
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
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
    npm_cmd = shutil.which("npm") or shutil.which("npm.cmd")

    for platform, _destination, _installed, _skipped, present_targets in results:
        for name, target in present_targets:
            scripts_dir = target / "scripts"
            package_json = scripts_dir / "package.json"
            node_modules = scripts_dir / "node_modules"
            if not package_json.is_file() or node_modules.exists():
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

            completed = subprocess.run(
                [npm_cmd, "install", "--no-audit", "--no-fund", "--omit=dev"],
                cwd=str(scripts_dir),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
            if completed.returncode == 0:
                messages.append(f"[{platform}] 已安裝 {name} 的 Node 依賴：{node_modules}")
            else:
                has_error = True
                detail = (completed.stderr or completed.stdout or "").strip().splitlines()
                summary = detail[-1] if detail else f"結束碼 {completed.returncode}"
                messages.append(f"[{platform}] 安裝 {name} Node 依賴失敗（{scripts_dir}）：{summary}")

    return messages, has_error


def main() -> int:
    parser = argparse.ArgumentParser(
        description="將 GitHub Repository 內的 skills 安裝到 Codex、Claude Code、Antigravity 或多平台的目前專案。"
    )
    parser.add_argument("--url", required=True, help="GitHub Repository URL")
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
        help="若已安裝 skill 含 scripts/package.json 且缺少 scripts/node_modules，自動執行 npm install --no-audit --no-fund --omit=dev",
    )
    args = parser.parse_args()

    try:
        owner, repo, ref = parse_github_url(args.url, args.ref)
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
    except (OSError, ValueError, RuntimeError) as exc:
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
