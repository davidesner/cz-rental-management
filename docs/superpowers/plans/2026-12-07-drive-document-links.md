# Drive document links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents store a Google Drive link as `documentRef` for files in a Drive for desktop folder.

**Architecture:** A stdlib-only Python script reads the Drive for desktop extended attribute and
prints JSON. Skills call it before every doklad write. Tool descriptions recommend the link.

**Tech Stack:** Python 3 stdlib (`subprocess`, `json`, `unittest`), macOS `xattr` CLI, TypeScript zod descriptions.

**Spec:** `docs/superpowers/specs/2026-12-07-drive-document-links-design.md`

## Global Constraints

- No Google API, no credentials, no network.
- Link format exactly `https://drive.google.com/file/d/<id>/view`.
- Attribute name exactly `com.google.drivefs.item-id#S`.
- When no id is found, `documentRef` is the absolute path. Never drop a doklad.
- `mcp/package.json` version stays unchanged (no npm release).
- Plugin version 2.3.0 in both `plugin.json` files plus a CHANGELOG entry.

## Review Focus

- File outside Drive (no attribute): path fallback, exit code 0.
- Path that does not exist: per-file `error`, other files still processed, exit code 1.
- Non-macOS (`xattr` missing): path fallback, no crash.
- Attribute value with trailing newline or whitespace: stripped.
- Attribute value that is not a plausible id (empty, contains `/`): treated as missing.

---

### Task 1: `drive_link.py`

**Files:**
- Create: `plugins/rental-management/skills/rocni-vyuctovani/scripts/drive_link.py`
- Test: `plugins/rental-management/skills/rocni-vyuctovani/scripts/test_drive_link.py`

**Interfaces:**
- Produces: `read_drive_id(path: Path, reader=_xattr_reader) -> str | None`,
  `document_ref(path: Path, reader=_xattr_reader) -> dict` returning
  `{"path": str, "documentRef": str, "source": "drive" | "path"}` or `{"path": str, "error": str}`.
  CLI: `python3 drive_link.py <file>...` prints a JSON array; exit 1 if any entry has `error`.
  Added after verifying the real working folder: `lookup_mirror_id(path, drivefs_dir) -> str | None`
  reads the Drive for desktop sync databases (folders synced to "Computers"); a path result
  carries `reason: "outside-drive" | "pending"`. See the spec, "How it works".

- [ ] Tests (reader injected, no real xattr): id → link and `source: "drive"`; reader returns
  None → absolute path and `source: "path"`; `"abc\n"` stripped; `""` and `"a/b"` → path;
  missing file → `error`; reader raising `FileNotFoundError` (no `xattr` CLI) → path.
- [ ] Run `python3 -m unittest -v test_drive_link` in the scripts dir: FAIL (import error).
- [ ] Implement. `_xattr_reader` runs `xattr -p <attr> <path>`, returns None on non-zero exit.
- [ ] Run tests: PASS. Run CLI on a real file in `~/Library/CloudStorage/GoogleDrive-*`: `source: "drive"`.
- [ ] Commit.

### Task 2: Skills, tool descriptions, plugin version

**Files:**
- Modify: `plugins/rental-management/skills/rocni-vyuctovani/SKILL.md` (scripts list, step 5 MCP write, new section "Doklady")
- Modify: `plugins/rental-management/skills/smlouvy/SKILL.md` (where terms/amendments are written)
- Modify: `mcp/tools/cost-statements.ts`, `mcp/tools/contract-terms.ts`, `mcp/tools/property-tariffs.ts` (`documentRef` describe)
- Modify: `plugins/rental-management/.claude-plugin/plugin.json`, `.codex-plugin/plugin.json` → 2.3.0
- Modify: `plugins/rental-management/CHANGELOG.md`

- [ ] "Doklady" section: run the script, store its `documentRef`; idempotency compares that
  value; converting old path dokladů via `cost_statements_list/update` and
  `contract_terms_list/update`; tariffs reported only (no update tool); agent without local
  files leaves the doklad as is.
- [ ] Run `pnpm check:plugin-version`, `pnpm check:mcp-version`, `pnpm build`: all pass.
- [ ] Commit.
