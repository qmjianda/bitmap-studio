#!/usr/bin/env python3
"""bitmap-studio JSON -> C 头文件（示例脚本，不属于编辑器本身）。

用法:
    python3 json2h.py regs.json -o generated/regs.h
    python3 json2h.py regs.json                       # 输出到 stdout
    python3 json2h.py regs.json -o regs.h --no-accessors --macro-prefix CHIP_

它只做一件事：把编辑器导出的 JSON（schemaVersion 3）翻译成 `#define` 与
`static inline` 访问函数。不放位域结构体，原因见文件头注释。
"""
from __future__ import annotations

import argparse
import json
import re
import sys

SCHEMA = 3
IDENT = re.compile(r"[^0-9A-Za-z_]")

ACCESS_NOTE = {
    "RO": "read-only",
    "WO": "write-only",
    "RW": "read/write",
    "RC": "read clears",
    "W1C": "write 1 clears",
}


def macro(name: str) -> str:
    return IDENT.sub("_", name).upper().strip("_")


def parse_int(text, default=0) -> int:
    """接受 '0x10' / '0b1010' / '12' / 十进制字符串 / None。"""
    if text is None:
        return default
    if isinstance(text, int):
        return text
    s = str(text).strip().replace("_", "")
    if not s:
        return default
    try:
        if s.lower().startswith(("0x", "-0x")):
            return int(s, 16)
        if s.lower().startswith(("0b", "-0b")):
            return int(s, 2)
        if s.lower().startswith(("0o", "-0o")):
            return int(s, 8)
        return int(s, 10)
    except ValueError:
        return default


def hex_lit(value: int, bits: int) -> str:
    digits = max(1, (bits + 3) // 4)
    return f"0x{value:0{digits}X}u"


def parse_enums(text: str, width: int):
    """与编辑器的枚举语法一致：每行 NAME = VALUE，# 之后是注释。"""
    out, bad = [], []
    for raw in (text or "").splitlines():
        line = raw.split("#")[0].strip()
        if not line:
            continue
        if "=" not in line:
            bad.append(f"缺少 '=': {raw.strip()}")
            continue
        name, _, value = line.partition("=")
        name, value = name.strip(), value.strip()
        if not name:
            bad.append(f"枚举名为空: {raw.strip()}")
            continue
        v = parse_int(value, default=-1)
        if v < 0 or v >= (1 << width):
            bad.append(f"{name} 的取值 {value} 超出 {width} bit")
            continue
        out.append((name, v))
    return out, bad


def build_header(doc, args) -> tuple[str, list[str]]:
    warnings: list[str] = []
    bitmaps = doc.get("bitmaps") or []
    if not bitmaps:
        raise SystemExit("JSON 里没有 bitmaps")

    lines: list[str] = []
    w = lines.append

    guard = macro(f"{args.guard}")
    w("/* ------------------------------------------------------------------")
    w(" * 由 bitmap-studio 导出的 JSON 生成，请勿手改。")
    w(f" * 来源: {doc.get('exportedAt', '?')}  schema: v{doc.get('schemaVersion')}")
    w(" *")
    w(" * 这里只提供 POS/MSK 宏与访问函数，不生成位域结构体：C 的位域布局")
    w(" * 依赖编译器与字节序，换个 toolchain 就不能用了，寄存器映射必须可预测。")
    w(" * ------------------------------------------------------------------ */")
    w(f"#ifndef {guard}")
    w(f"#define {guard}")
    w("")
    w("#include <stdint.h>")
    w("")

    for bm in bitmaps:
        name = bm.get("name") or "REG"
        prefix = macro(name)
        bits_per_row = int(bm.get("bitsPerRow") or 32)
        rows = int(bm.get("rows") or 1)
        total = bits_per_row * rows
        if total > 64:
            warnings.append(f"{name}: 共 {total} 位，超过 64 位，跳过")
            continue
        base = parse_int(bm.get("base"))
        ctype = "uint64_t" if total > 32 else "uint32_t"

        w(f"/* {name}" + (f" — {bm['desc']}" if bm.get("desc") else "") + " */")
        w(f"#define {prefix}_BASE  0x{base:08X}u")
        w(f"#define {prefix}_BITS  {total}u")

        fields = sorted(bm.get("fields") or [], key=lambda f: parse_int(f.get("startBit")))
        used = 0
        for f in fields:
            start = parse_int(f.get("startBit"))
            width = max(1, parse_int(f.get("width"), 1))
            if start + width > total:
                warnings.append(f"{name}.{f.get('name')}: 超出 {total} 位，已跳过")
                continue
            ftype = f.get("type") or "uint"
            fname = macro(f.get("name") or f"FIELD_{start}")
            access = f.get("access") or "RW"
            reset = parse_int(f.get("reset"))
            desc = (f.get("desc") or "").replace("\n", " ").strip()
            note = ACCESS_NOTE.get(access, access)

            if ftype == "reserved":
                w(f"/* reserved: bits {start + width - 1}:{start} */")
                continue

            tag = f"/* {note}, reset {hex_lit(reset, width)}"
            if desc:
                tag += f", {desc}"
            tag += " */"
            w(f"#define {prefix}_{fname}_POS   {start}u")
            w(f"#define {prefix}_{fname}_MSK   ({hex_lit(((1 << width) - 1) << start, total)})")
            if width > 1:
                w(f"#define {prefix}_{fname}_WIDTH {width}u")
            w(tag)
            used += width

            if ftype == "enum" and f.get("enums"):
                entries, bad = parse_enums(f["enums"], width)
                warnings.extend(f"{name}.{f.get('name')}: {b}" for b in bad)
                if entries:
                    w(f"typedef enum {{")
                    for ename, eval_ in entries:
                        w(f"    {prefix}_{fname}_{macro(ename)} = {eval_},")
                    w(f"}} {prefix}_{fname}_t;")
            w("")

        w(f"typedef {ctype} {prefix.lower()}_t;")
        w(f"/* 宽度自检：寄存器占 {total} 位 */")
        w(f"typedef char {prefix}_size_check[(sizeof({prefix.lower()}_t) * 8 >= {total}) ? 1 : -1];")
        w("")

        if not args.no_accessors:
            for f in fields:
                if (f.get("type") or "") == "reserved":
                    continue
                start = parse_int(f.get("startBit"))
                width = max(1, parse_int(f.get("width"), 1))
                if start + width > total:
                    continue
                fname = macro(f.get("name") or f"FIELD_{start}")
                lower = prefix.lower()
                w(f"static inline {ctype} {lower}_get_{fname.lower()}({ctype} r)")
                w("{")
                w(f"    return ({ctype})((r & {prefix}_{fname}_MSK) >> {prefix}_{fname}_POS);")
                w("}")
                if (f.get("access") or "RW") not in ("RO", "RC"):
                    w(f"static inline {ctype} {lower}_set_{fname.lower()}({ctype} r, {ctype} v)")
                    w("{")
                    w(f"    return ({ctype})((r & ~{prefix}_{fname}_MSK) | ((v << {prefix}_{fname}_POS) & {prefix}_{fname}_MSK));")
                    w("}")
                w("")

        if used == 0:
            warnings.append(f"{name}: 没有任何非保留字段")

    w(f"#endif /* {guard} */")
    return "\n".join(lines) + "\n", warnings


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="bitmap-studio JSON -> C header")
    ap.add_argument("json", help="编辑器导出的 JSON 文件，或 - 表示 stdin")
    ap.add_argument("-o", "--out", help="输出文件（缺省写 stdout）")
    ap.add_argument("--macro-prefix", default="", help="所有宏名再加一层前缀，如 CHIP_")
    ap.add_argument("--guard", default="", help="头文件 guard 名，缺省由文件名推导")
    ap.add_argument("--no-accessors", action="store_true", help="只生成宏，不生成 static inline 函数")
    args = ap.parse_args(argv)

    raw = sys.stdin.read() if args.json == "-" else open(args.json, encoding="utf-8").read()
    try:
        doc = json.loads(raw)
    except json.JSONDecodeError as exc:
        print(f"JSON 解析失败: {exc}", file=sys.stderr)
        return 2

    version = doc.get("schemaVersion")
    if version != SCHEMA:
        print(f"警告: 期望 schemaVersion {SCHEMA}，实际 {version}", file=sys.stderr)

    # 允许直接喂 {"bitmaps": [...]} 或裸数组
    if isinstance(doc, list):
        doc = {"bitmaps": doc}
    if args.macro_prefix:
        for bm in doc.get("bitmaps") or []:
            bm["name"] = args.macro_prefix + (bm.get("name") or "REG")

    if not args.guard:
        stem = (args.out.rsplit("/", 1)[-1].rsplit("\\", 1)[-1] if args.out else "regs.h")
        args.guard = stem

    text, warnings = build_header(doc, args)

    if args.out:
        import os

        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        print(f"{args.out}: {len(text.splitlines())} 行", file=sys.stderr)
    else:
        sys.stdout.write(text)

    for msg in warnings:
        print(f"warning: {msg}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
