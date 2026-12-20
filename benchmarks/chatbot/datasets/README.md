# Chatbot benchmark datasets

## Current single-course Pilot

- `pilot-20.draft.json`: 20 source-grounded draft questions from the primary-course
  PDFs. All entries are `PENDING_REVIEW`; split is 20 Development / 0 Test.
- `pilot-20.review.csv` and `pilot-20.review.md`: reviewer-facing copies of each
  question, answer, key points, evidence, source pages/chunks, paraphrase, and status.
- `pilot-paraphrase.draft.json`: one paraphrase for each Pilot question; all pairs
  are `PENDING_REVIEW` and are not extra Golden Dataset items.
- `pilot-20.schema.json`: Pilot question shape, including source filenames and
  artifact-local chunk IDs.

The `primary-course` value is a dataset scope label, not a production course ID.
No database ingestion has occurred, so `expectedDocumentIds` is empty. Offline chunk
UUIDs are not production IDs and may change if extraction is rerun.

The Pilot is Development-only and must not be used as the final Test Set. No question
may be scored as gold until a designated human reviewer approves it.
Cross-course authorization/retrieval is `NOT_EVALUATED`.

## Historical sample

`golden-dataset.json` is an earlier pending-review sample and is not the active
primary-course Pilot. Do not mix it into this dataset without a separately reviewed
scope and split.
