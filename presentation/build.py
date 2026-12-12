"""Builds the talk as ONE self-contained HTML file (pictures, fonts and three.js inside).

    python build.py          -> PackagingDefect-Lab-presentation.html (works offline: the one to present)
    python build.py --web    -> web-build/index.html (three.js from a CDN, for a hosted page)

Reads src/deck.html, src/factory.js and assets/.
three.js is taken from the web app's node_modules (web/node_modules/three/build).
"""
import base64
import json
import mimetypes
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "assets"
THREE = HERE.parent / "web" / "node_modules" / "three" / "build"
OUT = HERE / "PackagingDefect-Lab-presentation.html"
WEB_OUT = HERE / "web-build" / "index.html"

OFFLINE_BLOCK = (
    '<script type="text/plain" id="src-three-core">{{THREE_CORE}}</script>\n'
    '<script type="text/plain" id="src-three-module">{{THREE_MODULE}}</script>\n'
    '<script type="text/plain" id="src-factory">{{FACTORY}}</script>'
)
SEARCH_META = (
    '<meta name="claude:search" content="Diaporama HTML de neuf slides qui pr\u00e9sente PackagingDefect Lab, '
    "un mod\u00e8le d'IA qui rep\u00e8re les plaquettes de m\u00e9dicaments d\u00e9fectueuses. Une courte histoire en photos, "
    "une ligne de conditionnement en 3D avec cam\u00e9ra, \u00e9cran de contr\u00f4le et bac de rejet, puis l'architecture, "
    'le mod\u00e8le, les technologies et la d\u00e9mo. Navigation au clavier ou au clic, avec notes et minuteur.">'
)

MIME = {".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png"}


def data_uri(name: str) -> str:
    path = ASSETS / name
    mime = MIME.get(path.suffix) or mimetypes.guess_type(path.name)[0]
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def script_text(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    # stored inside <script type="text/plain">: these would end or confuse the element
    if re.search(r"</script|<!--", text, re.IGNORECASE):
        raise SystemExit(f"{path.name} contains '</script' or '<!--': cannot be inlined as is")
    return text


def web_loader() -> str:
    """The factory scene as a classic inline script that imports three.js from jsDelivr."""
    version = json.loads((THREE.parent / "package.json").read_text(encoding="utf-8"))["version"]
    code = script_text(HERE / "src" / "factory.js")
    for old, new in (("import * as THREE from 'three'\n", ""), ("export function createFactory", "function createFactory")):
        if code.count(old) != 1:
            raise SystemExit(f"factory.js: expected one {old.strip()!r}")
        code = code.replace(old, new)
    cdn = f"https://cdn.jsdelivr.net/npm/three@{version}/build/three.module.js"
    return (
        "<script>\n// three.js comes from a CDN in this build; the offline build carries it inside the page\n"
        f"window.factoryModule = import({json.dumps(cdn)}).then((THREE) => {{\n{code}\nreturn {{ createFactory }}\n}})\n"
        "window.factoryModule.catch((e) => console.error('three.js', e))\n</script>"
    )


def build_web(html: str) -> None:
    if OFFLINE_BLOCK not in html or "</title>" not in html:
        raise SystemExit("deck.html: offline script block or <title> not found")
    html = html.replace(OFFLINE_BLOCK, web_loader()).replace("</title>", "</title>\n" + SEARCH_META, 1)
    WEB_OUT.parent.mkdir(exist_ok=True)
    WEB_OUT.write_text(html, encoding="utf-8")
    print(f"{WEB_OUT.relative_to(HERE)}: {WEB_OUT.stat().st_size / 1e6:.1f} MB")


def main() -> None:
    html = (HERE / "src" / "deck.html").read_text(encoding="utf-8")
    html = re.sub(r"\{\{ASSET:([^}]+)\}\}", lambda m: data_uri(m.group(1)), html)
    if "--web" in sys.argv[1:]:
        return build_web(html)
    # check the template only: three.js's own comments contain double braces
    left = set(re.findall(r"\{\{[A-Z_]+(?::[^}]*)?\}\}", html)) - {"{{THREE_CORE}}", "{{THREE_MODULE}}", "{{FACTORY}}"}
    if left:
        raise SystemExit(f"unreplaced placeholders: {sorted(left)[:5]}")
    parts = {
        "{{THREE_CORE}}": script_text(THREE / "three.core.js"),
        "{{THREE_MODULE}}": script_text(THREE / "three.module.js"),
        "{{FACTORY}}": script_text(HERE / "src" / "factory.js"),
    }
    for key, value in parts.items():
        if key not in html:
            raise SystemExit(f"placeholder {key} missing from deck.html")
        before, after = html.split(key, 1)
        html = before + value + after
    OUT.write_text(html, encoding="utf-8")
    print(f"{OUT.name}: {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
