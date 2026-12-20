# Pilot data intake — single-course scope

## Current input

The approved scope for this preparation phase is only:

`benchmarks/chatbot/input-documents/primary-course/`

The folder currently contains eight Vietnamese Marketing lecture PDFs (246 pages
total). A secondary-course folder or its documents are not required and are not a
blocker. Cross-course retrieval and authorization checks are `NOT_EVALUATED`.

## Formats and preparation

- Searchable PDF is preferred when page-grounded evidence is required.
- DOCX and PPTX may be accepted by the existing pipeline, but page, table, formula,
  image, or slide structure may not be preserved.
- Avoid scanned/image-only files when text evidence is needed. The current pipeline
  does not OCR document images.
- Use only course materials permitted for this benchmark; omit student submissions and
personal data.

## Location and isolation

For offline intake, place files only in `primary-course/`; do not put them under
`src`, `public`, or `dist`, and do not commit source documents.

The files are currently processed offline and have not been uploaded or ingested.
After a dedicated benchmark database and private file directory have been approved,
use only that benchmark environment and its lecturer test account for ingestion.
Do not upload through production UI or write to the production database.

## Existing pipeline

The inspection script calls the Baseline V0 `splitTextIntoChunks` helper directly.
It does not change model, prompt, retrieval, chunking, database, or API behavior.
Document embeddings are produced only after explicit approval and benchmark
environment setup; this offline intake performs no Gemini or embedding calls.

## Current artifacts

- `results/document-inventory.json`
- `results/chunk-inventory.json`
- `datasets/pilot-20.draft.json`
- `datasets/pilot-20.review.csv`
- `datasets/pilot-20.review.md`
- `datasets/pilot-paraphrase.draft.json`
- `../../docs/chatbot-pilot-data-report.md`

All questions and paraphrases remain `PENDING_REVIEW`. Do not run a Pilot until the
human review, independent environment, evidence-ID mapping, and cost approval gates
are complete.
