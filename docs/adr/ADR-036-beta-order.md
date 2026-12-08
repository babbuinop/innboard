# ADR-036: Encounters and the AI assistant move in the betas; cloud foundations last

**Status:** Accepted

Amends the release order of ADR-019 (encounters were the slice after our campaign on InnBoard).

## Context

The plan put Encounters (E18) at release 0.8, right after our campaign ran on InnBoard, and listed the combat tracker among the MVP's required features. The betas were 1.1 Cloud foundations, 1.2 Advanced map editor and 1.3 AI assistant.

Decided with the GM on 2026-12-02: the tracker is not what the table misses most, an AI assistant is worth more to the GM than cloud sync, and the cloud is the largest and least needed piece for one local table.

## Decision

- **Encounters become a beta feature.** E18 leaves the 0.x series, release 1.0 and the MVP, and is release **1.3**. Its stories become P2. Token auras (the importer's known limit, ADR-032) come with it.
- **The rest of the old 0.8 stays early.** The character portrait and NPC names on the TV join campaign and content management, which becomes release **0.8**; the GM workspace is 0.9 and stability and portability 0.10.
- **The betas are ordered** 1.0 Initial public release, **1.1 AI assistant**, **1.2 Advanced map editor**, **1.3 Encounters**, **1.4 Cloud foundations** (last).
- **The AI assistant needs no cloud.** No account and no sync service: the GM enters their own provider key or a local model endpoint, behind a provider interface. AI is off by default and the table works fully offline without it.
- **AI encounter help is text until 1.3.** In 1.1, E14-US02 produces encounter ideas as text only; generating a creature definition (definition plus N numbered instances) is a new E18 story, E18-US05, in 1.3.

## Consequences

- Until 1.3, fights are tracked off the app (paper, or the GM's own way). Retiring the earlier engine for play does not wait for a tracker: it never had one.
- The phone shows no statistics or hit points until 1.3.
- The extraction of registered realtime command handlers no longer waits for encounters: it happens with the next realtime command, whichever feature adds it.
- Finished release specs and the CHANGELOG keep their old "0.8" mentions as history.

## Amendment (2026-12-08)

Decided with the GM after `v1.0.0-beta.1`. The betas are **named milestones**, in this order: The Demo Table, Lamplight (visual update and in-app tour), The Assistant, The Cartographer (map editor, first part), The Dungeon Weaver (AI dungeons), Bring Your Hero (character sheets), Encounters, The Workshop (map editor, second part). Their version numbers follow ADR-027 as amended. **Cloud foundations leave the backlog**: not a priority for a tool whose point is the local table. ADR-011 still stands, so nothing done now may block a hosted deployment later. The AI's shape is ADR-041.
