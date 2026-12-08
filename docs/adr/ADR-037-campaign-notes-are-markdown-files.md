# ADR-037: Campaign notes are Markdown files in the campaign folder

**Status:** Accepted

Amends ADR-030 (a campaign is a folder: the folder gains `notes/`) and replaces the NPC, Item, Location and content-link entities of DOMAIN_MODEL §11 to §14.

## Context

Release 0.9 brings the campaign's planning into InnBoard: NPCs, items, places, enemies, session scripts and the story's key moments (spec `docs/specs/0.9-campaign-notes.md`). The domain model planned a table per content type (NPC, Item, Location) plus a link table, all in the database.

Decided with the GM on 2026-12-06: the GM wants everything organised as linked notes in folders of their choosing, and wants the content shaped so that an AI assistant (1.1, ADR-036) can retrieve it later. The alternatives were rows per type in the campaign database (simple to keep consistent, opaque to any other tool), and reading an existing Obsidian vault in place (ties the product to one tool).

## Decision

- **A note is a Markdown file** with YAML frontmatter under the campaign folder's `notes/`, in any subfolders. The files are the source of truth.
- **One entity, Note, with a kind** from a fixed list (NPC, item, location, enemy, session script, key moment, free note). The kind is in the frontmatter, never inferred from the folder. Kind-specific fields are few and in the frontmatter (an enemy's free stats; a key moment's date, order and lock). GM-defined kinds come later.
- **The file name is the identity**, unique across the folder tree and compared case-insensitively. There is no hidden id. Renaming rewrites every `[[link]]` to the note, as one operation.
- **Links are `[[Name]]`**, resolved to a note, then a dungeon, a map or a handout, by name.
- **The index is derived**: built from the files when the campaign opens and kept current by the app's own writes. It is never the source of truth and can always be rebuilt.
- **Notes are GM only.** No snapshot carries them; giving something to the table stays a handout's job.
- **Obsidian compatibility is not a goal.** The format happens to be close to Obsidian's; nothing is promised, and no vault importer is built.
- **The shape is for agents**: one note per thing, `kind`, `aliases`, `tags`, a one-line `summary`, explicit links. No AI code before 1.1.

## Consequences

- Moving or copying the campaign folder moves the notes, and any tool or agent can read them with plain file access.
- Edits made outside the app while it runs are not seen until the campaign opens again; a save may overwrite them. Watching the folder is a later choice.
- Every file path from a request is a trust boundary: names are validated and resolved paths must stay inside `notes/`.
- Data that is about play, not about the plan (scenes marked played, session notes) lives in the campaign database, not in the notes.
- `ContentType`, `content_links` and the per-type tables leave DOMAIN_MODEL.
