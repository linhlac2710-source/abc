# Benchmark protocol

## Dataset integrity

Before each live run:

1. Validate JSON schema and unique question IDs.
2. Require every selected question to have `reviewStatus=APPROVED`.
3. Require approved `Development`/`Test` splits and no cross-split duplicates.
4. Preserve Test Set unchanged during all Development adjustments.
5. Record dataset hash and document versions.

## Modes

### A - Retrieval-only

Send the question to the existing embedding and cosine retrieval implementation.
Do not call the text-generation model.

Record retrieved chunk IDs and ranks. Compute Recall@K, Precision@K, MRR,
Hit Rate@K and retrieval latency.

### B - Oracle Context

Use only approved evidence in `expectedEvidence`. Keep the V0 Gemini text model
and prompt behavior in scope. Do not place `expectedAnswer` or key points directly
in the prompt.

### C - End-to-End V0

Use the current `/api/ai/chat` pipeline unchanged:

`Question -> existing retrieval -> existing context -> Gemini -> Answer`

Create a separate conversation for every repeat. Do not reuse conversation history.

## Metrics

- Answer Correctness: average fraction of approved key points covered.
- Faithfulness: claim-level support based on independent evidence; outputs are
  provisional and require manual review.
- Consistency: key-conclusion agreement across repeats, not exact text equality.
- Hallucination: at least one contradicted or unsupported claim.
- Citation Accuracy: actual reference points to an existing chunk/evidence.
- Abstention: refusal behavior for answerable and out-of-scope questions.
- Retrieval: Recall@K, Precision@K, MRR, Hit Rate@K.
- Performance: average, P50 and P95 latency; tokens and estimated cost.

## Manual review

For every live run, sample at least 20 results or 10% of the dataset, whichever
is larger, and compare deterministic/LLM-as-Judge results against reviewer labels.
The LLM evaluator model, prompt hash and cost must be recorded and never treated
as ground truth.

## Call limits

Pilot: 10 Development questions, 3 repeats, 30 End-to-End runs.
Official: 100 questions, 5 repeats, 500 End-to-End runs.
Retrieval-only and Oracle Context call counts must be reported separately.
No live call is permitted until approved cost and budget are recorded.
