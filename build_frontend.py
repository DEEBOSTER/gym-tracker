"""
Precompiles the frontend so phones don't have to:
  * static/app.js (JSX)  -> static/build/app.<hash>.js   (esbuild, minified; replaces in-browser Babel)
  * Tailwind classes     -> static/build/tailwind.<hash>.css (replaces the Tailwind CDN runtime)

The server (main.py, serve_index) uses these files only while static/build/build.json matches the
current sources. If app.js or index.html is edited without re-running this script, the page falls back
to the old in-browser Babel + Tailwind CDN, so nothing breaks; it is just slower.

Usage:  python build_frontend.py        (needs Node.js; installs build tools into frontend/node_modules)
"""
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
FRONTEND = os.path.join(ROOT, "frontend")
BUILD = os.path.join(STATIC, "build")


def source_hashes():
    """Must match main.py's _frontend_source_hashes(). Line endings are ignored: git on Windows
    checks files out with CRLF, Render (Linux) with LF."""
    with open(os.path.join(STATIC, "app.js"), "rb") as f:
        app_js = f.read().replace(b"\r\n", b"\n")
    with open(os.path.join(STATIC, "index.html"), "rb") as f:
        index_html = re.sub(rb"\?v=\d+", b"", f.read().replace(b"\r\n", b"\n"))
    js_sha = hashlib.sha256(app_js).hexdigest()
    css_sha = hashlib.sha256(app_js + b"\0" + index_html).hexdigest()
    return js_sha, css_sha


def run(cmd):
    print("$", " ".join(cmd))
    subprocess.run(cmd, cwd=FRONTEND, check=True, shell=(os.name == "nt"))


def main():
    if not shutil.which("npm"):
        sys.exit("Node.js (npm) not found. Install it: winget install OpenJS.NodeJS.LTS")
    if not os.path.isdir(os.path.join(FRONTEND, "node_modules")):
        run(["npm", "install", "--no-audit", "--no-fund"])

    js_sha, css_sha = source_hashes()
    os.makedirs(BUILD, exist_ok=True)
    for old in glob.glob(os.path.join(BUILD, "app.*.js")) + glob.glob(os.path.join(BUILD, "tailwind.*.css")):
        os.remove(old)

    js_name = f"app.{js_sha[:10]}.js"
    css_name = f"tailwind.{css_sha[:10]}.css"
    run(["npx", "esbuild", "../static/app.js", "--loader:.js=jsx", "--minify", "--charset=utf8",
         "--target=es2019,safari14,chrome90", f"--outfile=../static/build/{js_name}"])
    run(["npx", "tailwindcss", "-c", "tailwind.config.js", "-i", "tailwind.input.css",
         "-o", f"../static/build/{css_name}", "--minify"])

    with open(os.path.join(BUILD, "build.json"), "w", encoding="utf-8") as f:
        json.dump({"app_js_sha256": js_sha, "css_sources_sha256": css_sha, "js": js_name, "css": css_name}, f, indent=2)

    for name in (js_name, css_name):
        size = os.path.getsize(os.path.join(BUILD, name))
        print(f"  {name}: {size / 1024:.0f} KB")
    print("Done. Commit static/build/ together with your source changes.")


if __name__ == "__main__":
    main()
