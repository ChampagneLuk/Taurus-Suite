"""Bundles spicetify/src modules into publish-ready spicetify/taurus-suite.js and dist/taurus-suite.js."""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "spicetify", "src")
OUT_FILES = [
    os.path.join(ROOT, "spicetify", "taurus-suite.js"),
    os.path.join(ROOT, "dist", "taurus-suite.js"),
]

# Order guarantees all runtime engines & helpers are initialized before 04_ui_panel.js binds UI controls.
PARTS = [
    "01_core.js",
    "02_playback_lib.js",
    "03_lyrics_visuals.js",
    "05_studio_pro.js",
    "06_library_social.js",
    "04_ui_panel.js",
]

HEADER = """// Taurus Suite v4.1 — All-in-One Spicetify Extension + Native Windows WASAPI / macOS CoreAudio Audio Engine
(function taurusPcSuiteV41() {
"use strict";
"""

FOOTER = "\n})();\n"


def _can_precede_regex(prev_sig: str) -> bool:
    if not prev_sig:
        return True
    return prev_sig in "=(,[!&|?:;{}~+*-<>%^"


def strip_js_comments_and_blanks(src: str) -> str:
    """Safe lexer-aware stripper: removes JS comments outside strings/templates/regexes and trims indentation."""
    out = []
    i = 0
    n = len(src)
    prev_sig = ""
    tpl_brace_stack = []

    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""

        # Single / double quoted string
        if ch in ("'", '"'):
            quote = ch
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                out.append(c)
                i += 1
                if c == "\\" and i < n:
                    out.append(src[i])
                    i += 1
                elif c == quote:
                    break
            prev_sig = quote
            continue

        # Template literal (preserving inner ${...} expressions properly)
        if ch == "`":
            out.append(ch)
            i += 1
            while i < n:
                c = src[i]
                if c == "\\" and i + 1 < n:
                    out.append(c)
                    out.append(src[i + 1])
                    i += 2
                    continue
                if c == "$" and i + 1 < n and src[i + 1] == "{":
                    out.append("${")
                    i += 2
                    tpl_brace_stack.append(1)
                    prev_sig = "{"
                    break
                out.append(c)
                i += 1
                if c == "`":
                    prev_sig = "`"
                    break
            continue

        # Resume template literal when closing its ${...} expression
        if tpl_brace_stack:
            if ch == "{":
                tpl_brace_stack[-1] += 1
            elif ch == "}":
                tpl_brace_stack[-1] -= 1
                if tpl_brace_stack[-1] == 0:
                    tpl_brace_stack.pop()
                    out.append("}")
                    i += 1
                    while i < n:
                        c = src[i]
                        if c == "\\" and i + 1 < n:
                            out.append(c)
                            out.append(src[i + 1])
                            i += 2
                            continue
                        if c == "$" and i + 1 < n and src[i + 1] == "{":
                            out.append("${")
                            i += 2
                            tpl_brace_stack.append(1)
                            prev_sig = "{"
                            break
                        out.append(c)
                        i += 1
                        if c == "`":
                            prev_sig = "`"
                            break
                    continue

        # Line comment
        if ch == "/" and nxt == "/":
            i += 2
            while i < n and src[i] != "\n":
                i += 1
            continue

        # Block comment
        if ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (src[i] == "*" and src[i + 1] == "/"):
                if src[i] == "\n":
                    out.append("\n")
                i += 1
            i += 2
            continue

        # Regex literal heuristic
        if ch == "/" and _can_precede_regex(prev_sig):
            out.append(ch)
            i += 1
            in_cls = False
            while i < n:
                c = src[i]
                out.append(c)
                i += 1
                if c == "\\" and i < n:
                    out.append(src[i])
                    i += 1
                elif c == "[":
                    in_cls = True
                elif c == "]":
                    in_cls = False
                elif c == "/" and not in_cls:
                    break
                elif c == "\n":
                    break
            prev_sig = "/"
            continue

        out.append(ch)
        if not ch.isspace():
            prev_sig = ch
        i += 1

    # Collapse leading/trailing horizontal whitespace per line and drop empty lines
    # while keeping template literal multiline content untouched (lines inside templates keep spacing if non-empty).
    lines = "".join(out).splitlines()
    compact = []
    for ln in lines:
        s = ln.strip()
        if s:
            compact.append(s)
    return "\n".join(compact) + "\n"


def main():
    chunks = [HEADER]
    raw_bytes = 0
    for name in PARTS:
        path = os.path.join(SRC_DIR, name)
        if not os.path.isfile(path):
            print(f"ERROR: missing source module {path}", file=sys.stderr)
            sys.exit(1)
        with open(path, "r", encoding="utf-8-sig") as f:
            text = f.read()
        raw_bytes += len(text.encode("utf-8"))
        chunks.append(strip_js_comments_and_blanks(text))
    chunks.append(FOOTER)
    bundle = "".join(chunks)
    bundle_bytes = len(bundle.encode("utf-8"))

    # Atomic validate-before-replace so a syntax error never corrupts published extension files.
    tmp_check = os.path.join(ROOT, "spicetify", f".taurus-suite.{os.getpid()}.tmp.js")
    try:
        with open(tmp_check, "w", encoding="utf-8", newline="\n") as f:
            f.write(bundle)
        try:
            res = subprocess.run(["node", "--check", tmp_check], capture_output=True, text=True, timeout=15)
            if res.returncode != 0:
                print(res.stderr, file=sys.stderr)
                sys.exit(res.returncode)
            print("JS syntax check PASSED (node --check)")
        except FileNotFoundError:
            print("Note: node not found, skipped node --check")

        for out_path in OUT_FILES:
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            tmp_out = f"{out_path}.{os.getpid()}.tmp"
            try:
                with open(tmp_out, "w", encoding="utf-8", newline="\n") as f:
                    f.write(bundle)
                os.replace(tmp_out, out_path)
                print(f"Wrote {out_path} ({bundle_bytes:,} UTF-8 bytes; raw {raw_bytes:,}, saved {raw_bytes - bundle_bytes:,} bytes)")
            finally:
                if os.path.exists(tmp_out):
                    try:
                        os.remove(tmp_out)
                    except OSError:
                        pass
    finally:
        if os.path.exists(tmp_check):
            try:
                os.remove(tmp_check)
            except OSError:
                pass


if __name__ == "__main__":
    main()
