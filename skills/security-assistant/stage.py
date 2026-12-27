import argparse
import re
import shutil
import tempfile
from pathlib import Path

source = Path(__file__).resolve().parent
root = Path(tempfile.gettempdir()).resolve()
files = ("SKILL.md", "review.md", "stage.py")


def clean(folder):
    if (folder.parent != root or folder.resolve() != folder or
            not re.fullmatch(r"security-assistant-[a-z0-9_]{8}", folder.name)):
        raise ValueError("Unexpected temporary directory")
    for name in files:
        target = folder / name
        if target.exists() and (target.is_symlink() or
                                target.read_bytes() != (source / name).read_bytes()):
            raise ValueError("Unexpected file in temporary directory")
    for name in files:
        (folder / name).unlink(missing_ok=True)
    folder.rmdir()


parser = argparse.ArgumentParser()
parser.add_argument("--clean", type=Path)
args = parser.parse_args()
if args.clean:
    clean(args.clean)
else:
    folder = Path(tempfile.mkdtemp(prefix="security-assistant-", dir=root))
    try:
        for name in files:
            shutil.copyfile(source / name, folder / name)
    except Exception:
        clean(folder)
        raise
    print(folder)
