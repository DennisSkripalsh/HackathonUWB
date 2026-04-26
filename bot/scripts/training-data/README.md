# Text-classifier training data

Plain text files, one labeled example per line. Edit these directly — no Swift required.

## Files

| File | Used by | Label |
|---|---|---|
| `ai.txt` | TextRiskAIClassifier | `ai` |
| `human.txt` | TextRiskAIClassifier | `human` |
| `fraud.txt` | FraudIntentClassifier | `fraud` |
| `legit.txt` | FraudIntentClassifier | `legit` |

## Editing rules

- **One example per line.** Just plain text — no quotes, no commas, no Swift syntax.
- **Blank lines are ignored** — feel free to use them as visual separators.
- **`#` at start of line is a comment** — useful for grouping (`# IRS scams`).
- **Don't rename the files** — the loader looks for these exact names.
- **Aim for class balance** within each classifier (ai ≈ human, fraud ≈ legit). The script reports per-class counts at run time.

## Re-train after editing

From repo root:

```bash
swift bot/scripts/train_text_classifier.swift
xcrun coremlcompiler compile TextRiskAIClassifier.mlmodel app/ios/Hestia/Models
xcrun coremlcompiler compile FraudIntentClassifier.mlmodel app/ios/Hestia/Models
rm -f TextRiskAIClassifier.mlmodel FraudIntentClassifier.mlmodel
cd app/ios && xcodebuild -workspace Hestia.xcworkspace -scheme Hestia \
  -destination 'generic/platform=iOS Simulator' clean build
```

The script prints `train_err / validation_err / eval_err` per class. Watch for:

- **train_err = 0.0 with very few iterations** → corpus is trivially separable; the model learned but won't generalize. Add harder/borderline examples.
- **validation_err > 0.20** → contradictory or noisy examples. Find the misclassified validation rows the script logs and fix them.

## Tip: feeding real call transcripts

ASR errors and disfluencies are *good* training signal — paste Whisper output as-is rather than cleaning it up. The model learns what real transcripts look like.
