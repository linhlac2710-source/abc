# Chatbot benchmark baseline

The benchmark is independent of production behavior. It does not modify production
chatbot code, database state, or call Gemini unless a later phase receives explicit
approval.

## Commands

```powershell
npm run benchmark:dry-run
npm run benchmark:dry-run -- --mode retrieval-only --repeats 3
npm run benchmark:dry-run -- --mode oracle-context
npm run benchmark:pilot:dry-run
```

`benchmark:pilot:dry-run` validates the approved snapshot and existing benchmark
vectors read-only, then writes a 160-run plan to `results/pilot-v0/`. It makes no
provider calls, does not re-embed documents, and refuses to overwrite an existing
result directory or human-review file. The full Pilot live executor is not
implemented; budget approval and a fresh quota check are still required before any
provider request.

The generic benchmark CLI is separate from the Pilot dry-run. Its default dataset
is `datasets/pilot-20.approved.json`. Passing `--execute` enters the legacy Smoke
executor; it does not run the full Pilot and must not be used without separate
approval.

## Modes

- `retrieval-only`: evaluate retrieval metrics without generation.
- `oracle-context`: run generation against approved evidence after approval.
- `end-to-end`: record the existing retrieval -> prompt -> Gemini pipeline after
  approval.

## Current data status

The primary-course input contains eight Marketing PDFs (246 pages, 81 chunks).
The approved Development dataset has 20 questions and 20 approved paraphrase pairs;
18 questions are answerable and 2 are unanswerable. Smoke Test results are stored
in `results/pilot-smoke-v0/` and remain pending semantic human review. The full
Pilot has not run; its dry-run artifacts explicitly distinguish planned records
from measured results.

The benchmark database contains 81 reusable vectors (dimension 3072) matching the
approved snapshot; the Pilot dry-run does not recreate them. Provider quota is not
re-checked offline. Cross-course authorization checks remain `NOT_EVALUATED`, not
PASS. See [the Pilot V0 report](../../docs/chatbot-pilot-v0-report.md) for the
Smoke analysis, dry-run call plan, estimates, blockers, and human-review artifacts.
