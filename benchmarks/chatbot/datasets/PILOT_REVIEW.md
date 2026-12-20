# Pilot 20 - reviewer instructions

## Scope and status

The active draft is `pilot-20.draft.json`, based only on primary-course documents.
All 20 questions and their 20 paraphrases are `PENDING_REVIEW`. Development/Test
split is 20/0; this is not the final Test Set.

Secondary-course documents are not required for this Pilot. Cross-course retrieval
and authorization checks are `NOT_EVALUATED`, not PASS.

## Distribution

- 4 definition
- 4 explanation
- 3 comparison
- 3 application
- 2 multi_source
- 2 formula_table
- 2 out_of_scope

## Required review for every row

1. Confirm the question and its expected answer against the cited source PDF.
2. Check the evidence text, page marker, and artifact-local chunk ID.
3. Confirm required key points, difficulty, and answerable status.
4. For out-of-scope items, confirm that no supporting answer exists in the supplied
   primary-course corpus and that the expected behavior is abstention.
5. Confirm the paraphrase requests the same answer as the original.
6. Record comments/corrections in the review CSV or Markdown file.
7. Leave the review status `PENDING_REVIEW` until a designated human reviewer
   explicitly approves the item.

`courseId: "primary-course"` is a dataset label, not a production ID. Since there has
been no benchmark database ingestion, `expectedDocumentIds` is empty; use the PDF
filename and page for review. Offline chunk UUIDs are not production IDs and may
change if extraction is rerun.

The benchmark runner must execute only approved questions and only after the
independent benchmark environment has been confirmed. `--execute` remains disabled
in this phase.
