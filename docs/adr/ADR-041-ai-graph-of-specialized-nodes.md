# ADR-041: The AI assistant is a LangGraph.js graph of specialized nodes

**Status:** Accepted

Refines ADR-036 (the AI assistant needs no cloud). Decided with the GM on 2026-12-08.

## Context

The GM wants AI help for several distinct jobs: answering questions about the campaign, drafting notes, summarizing an evening, designing dungeons, filling rooms the GM drew, drafting creatures. Each job needs its own prompt, tools and validation, and some need several steps (a dungeon: layout, rooms, contents, validation against a schema). InnBoard is one Electron application installed on macOS, Windows and Linux, with a TypeScript server; the GM tests with free OpenRouter models and expects every GM to bring their own provider.

## Decision

- **The assistant is a graph of specialized nodes**, built with **LangGraph.js** (the TypeScript port), running in the server process. The GM talks to an **Assistant** node that routes to the others. Nodes by release: Assistant, **RAG**, **Writer** and **Summarizer** (The Assistant); **Dungeon** and **Room filler** (The Dungeon Weaver, after the map editor's dungeon format); **Creature** (Encounters, E18-US05).
- **No Python.** A Python sidecar would mean a Python runtime per platform in every installer and a process to supervise. A node that truly needs a Python-only library gets its own ADR first.
- **One provider adapter: OpenAI-compatible** (base URL, key, model chosen by the GM). It covers OpenRouter, Ollama, LM Studio and OpenAI, and through OpenRouter most hosted models. A native adapter is added only if one is needed. The key is stored with Electron `safeStorage`, never in the campaign folder or a backup. Setup shows where the campaign's notes are sent (free models may log or train on prompts).
- **RAG uses local embeddings** from the start (no full-text stage): a small multilingual model run in-process with transformers.js, **downloaded once** when the GM turns AI on, then offline; a "use a model folder" option serves machines with no network. The index is derived data in the campaign's database, rebuilt on demand and left out of backups and exports.
- **The AI reads, and only proposes.** It reads the open campaign's notes, handouts, map names and session notes; every new note or edit is a proposal the GM accepts. It is GM-only: in Planning and as a Session-mode pane, never on a table device (a secret-search test proves it). Off by default.

## Consequences

- LangGraph.js and its LangChain core become dependencies of the server (pinned, ADR-022), and a node is a unit of test with a fake model.
- The embeddings model is not in the installers; the first use of AI needs the network or a model folder.
- AI never writes code that runs (ADR-042): generated dungeons are data.
