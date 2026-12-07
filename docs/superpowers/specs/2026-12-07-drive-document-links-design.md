# Google Drive links for documents

Design spec - 2026-12-07 (short)

## Intent

A doklad (`documentRef`) should open the source PDF in one click, for every user, not only on
the machine where the agent wrote it. Today agents store a local path, which the UI can only
print as text. Users keep their working folder in Google Drive for desktop, so the file
already lives on Drive.

## Goals, non-goals

- **Goal:** when an agent records a doklad for a file Google Drive for desktop knows, it
  stores `https://drive.google.com/file/d/<id>/view` instead of the path.
- **Goal:** existing records whose `documentRef` is a path can be converted once, on request.
- **Non-goal:** any Google API, OAuth client, service account or change to sign-in.
- **Non-goal:** a file picker in the web UI. That is the later option 2 and needs no data change.
- **Anti-goal:** losing a doklad. When no Drive id is found, the path is kept as today.

## How it works

Drive for desktop knows the Drive file id in two ways, both local, no network, no credentials:

1. **Mounted "My Drive"** (`~/Library/CloudStorage/GoogleDrive-<account>/`): every file has the
   extended attribute `com.google.drivefs.item-id#S`.
2. **Local folders synced to "Computers"** ("My Mac" in Drive preferences): files carry no
   attribute. Drive keeps per account `mirror_sqlite.db` (`mirror_item`: `inode`,
   `local_filename`, `stable_id`) and `mirror_metadata_sqlite.db` (`stable_ids`: `stable_id`,
   `cloud_id`) under `~/Library/Application Support/Google/DriveFS/<account>/`. The script maps
   the file's inode to the cloud id, read-only, and only accepts a row whose filename matches
   (NFC-normalised, macOS stores NFD). A tracked row without a cloud id means the upload is
   pending.

The second source is undocumented. Any error reading it falls back to the path.

Verified on the author's machine (2026-12-07): all 554 files of the synced working folder that
resolved had a cloud id whose Drive title matches the local filename; the rest were not yet
synced.

The link opens for anyone who has access to the file in Drive.

## Approaches

1. **Agent writes the Drive link (picked).** No server change, the UI already renders URLs.
2. Option 1 plus Google Picker in the web UI (`drive.file`, non-sensitive scope). Later.
3. Server resolves paths via the Drive API. Needs a restricted scope and app verification. Rejected.

## Changes

The plugin moved to `davidesner/cz-rental-management-plugins` (PR #20 removes `agent-plugin/`
here). Skill, script and version changes land there; this repo only gets the tool descriptions.

- `plugins/rental-management/skills/rocni-vyuctovani/scripts/drive_link.py`: takes file paths, prints JSON
  per file with `documentRef` and `source` (`drive` | `path`), plus `reason`
  (`outside-drive` | `pending`) on a path. Attribute first, then the sync databases, then path.
  Unit-tested with fixture databases.
- `rocni-vyuctovani/SKILL.md` and `smlouvy/SKILL.md`: before writing a doklad, run the script
  and store its `documentRef`. Idempotency checks compare against that same value. A short
  procedure for converting old path-based dokladů through the existing `*_list` / `*_update`
  tools (cost statements, contract terms, evidence lists).
- New `property_tariffs_update` MCP tool and `PATCH /api/properties/:id/tariffs/:tariffId`:
  fixes amounts, deductible note, `documentRef` and note in place; `validFrom` / `validTo`
  stay immutable (SCD2).
- Plugin version 2.3.0 (minor, new script) in both `plugin.json` files plus a CHANGELOG entry.
- `mcp/tools/*` descriptions of `documentRef`: say "Drive link preferred, else path". The
  remote `/mcp` serves the same definitions, so the text reaches agents on deploy. The npm
  package version stays as is: no release. npm publishing has failed with `ENEEDAUTH` on
  every merge to `main` since 0.3.0, so a bump would not publish anyway.

## Left to the builder

- Windows Drive for desktop is unverified; the script falls back to the path there.

## Reach

- Remote `/mcp` users get the skill and script on merge to `main` (skills are read from GitHub).
  The agent fetches the script with `read_skill`, saves it and runs it locally.
- Plugin users get it on plugin update.
- The stdio npm package serves no skills, so its users only see the tool descriptions.
- An agent without local file access (e.g. claude.ai web) cannot read the attribute; the doklad
  stays as today.
