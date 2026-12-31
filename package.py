"""Build the installable Ladybird release without repository or test files."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent
files = [
    "manifest.json", "lookup.js", "background.js", "updates.js", "updates.html",
    "settings.js", "popup.html", "popup.css", "popup.js", "measure.js",
    "LICENSE", "FLAG-ICONS-LICENSE.txt", "README.md",
]
files.extend(sorted(str(path.relative_to(root)) for path in (root / "flags").glob("*.png")))
output = root / "roost.zip"
with ZipFile(output, "w", compression=ZIP_DEFLATED) as package:
    for name in files:
        package.write(root / name, name)
with ZipFile(output) as package:
    assert package.testzip() is None
    assert package.namelist() == files
print(output)
