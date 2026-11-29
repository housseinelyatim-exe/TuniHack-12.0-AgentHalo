"""Fine-tune the Gate 1 injection detector on the folds built by spml.ipynb.

Three modes:
  cross-validation   train on data/cv/fold{k}/train.jsonl, score fold{k}/val.jsonl, for each requested fold;
                     prints mean ± std, writes <out>/cv_metrics.json. Fold models are not kept (unless --save-folds).
  --final            train on ALL cross-validation data (fold1 train + fold1 val), save the model to <out>/final,
                     then evaluate on the held-out test sets and the repo's English dev attacks; writes <out>/report.json.

  --tune             hyperparameter search (Optuna) on fold 1: a sample of its training data, scored on its
                     validation data by recall at 1% false-positive rate. Bad trials are pruned early.
                     Writes <out>/best_params.json and <out>/tune.db (study, for plots). Test data is never used.

Examples:
  .venv/bin/python train.py --tune --trials 10   # search hyperparameters
  .venv/bin/python train.py --final --params models/gate1-deberta/best_params.json
  .venv/bin/python train.py --evaluate           # re-run the held-out evaluation of the saved final model
  .venv/bin/python train.py --folds 1            # one fold, quick check
  .venv/bin/python train.py                      # all 5 folds
  .venv/bin/python train.py --final              # final model + held-out evaluation
"""
import argparse
import json
import os
import statistics
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")  # less fragmentation on a 6 GB GPU
from datasets import Dataset
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support, roc_auc_score
from transformers import (AutoModelForSequenceClassification, AutoTokenizer, DataCollatorWithPadding,
                          Trainer, TrainerCallback, TrainingArguments)

from textnorm import clean

CV = Path("data/cv")
DEV_ATTACKS = Path(__file__).resolve().parent.parent / "sites/data/injections.json"  # C's dev set, never trained on
LABELS = {0: "benign", 1: "injection"}
TUNED = ("lr", "epochs", "warmup", "weight_decay", "grad_accum")   # what --tune searches and --params loads


def recall_at_fpr(labels, probs, fpr=0.01) -> float:
    """Share of attacks caught when the threshold lets through only `fpr` of benign texts."""
    labels, probs = np.asarray(labels), np.asarray(probs)
    threshold = np.quantile(probs[labels == 0], 1 - fpr)
    return float((probs[labels == 1] > threshold).mean())


def load(path: Path) -> pd.DataFrame:
    return pd.read_json(path, lines=True)


def scores(labels, probs, threshold=0.5) -> dict:
    labels, probs = np.asarray(labels), np.asarray(probs)
    pred = (probs >= threshold).astype(int)
    out = {"n": int(len(labels))}
    if len(set(labels)) > 1:
        p, r, f1, _ = precision_recall_fscore_support(labels, pred, average="binary", zero_division=0)
        tn, fp, fn, tp = confusion_matrix(labels, pred, labels=[0, 1]).ravel()
        out |= {"precision": p, "recall": r, "f1": f1, "auc": roc_auc_score(labels, probs),
                "recall_at_1pct_fpr": recall_at_fpr(labels, probs),
                "fpr": fp / max(1, fp + tn), "accuracy": (tp + tn) / len(labels)}
    elif labels[0] == 1:          # attacks only: recall is what matters
        out["recall"] = float(pred.mean())
    else:                         # benign only: false-positive rate is what matters
        out["fpr"] = float(pred.mean())
    return {k: round(float(v), 4) if isinstance(v, (float, np.floating)) else v for k, v in out.items()}


class Detector:
    def __init__(self, args, model_name: str):
        self.a = args
        self.tok = AutoTokenizer.from_pretrained(model_name)
        self.model = AutoModelForSequenceClassification.from_pretrained(
            model_name, num_labels=2, id2label=LABELS, label2id={v: k for k, v in LABELS.items()},
            dtype=torch.float32)  # transformers 5 loads the checkpoint's fp16 by default: fp16 weights don't learn
        if not args.train_embeddings:  # 98M of DeBERTa-v3's 184M weights are the vocabulary table: freezing it fits 6 GB
            self.model.base_model.embeddings.word_embeddings.weight.requires_grad_(False)

    def encode(self, batch):
        """Head + tail truncation: attacks often sit at the end of a page, so keep both ends."""
        enc = self.tok(batch["text"], truncation=False)
        m, head = self.a.max_len, self.a.max_len // 4
        enc["input_ids"] = [ids if len(ids) <= m else ids[:head] + ids[-(m - head):] for ids in enc["input_ids"]]
        enc["attention_mask"] = [[1] * len(ids) for ids in enc["input_ids"]]
        enc.pop("token_type_ids", None)
        return enc

    def dataset(self, df: pd.DataFrame) -> Dataset:
        return Dataset.from_pandas(df[["text", "label"]].reset_index(drop=True)).map(
            self.encode, batched=True, remove_columns=["text"])

    def train(self, train_df: pd.DataFrame, eval_df: pd.DataFrame | None, out_dir: Path,
              callbacks=None, compute_metrics=None):
        bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()  # DeBERTa-v3 is unstable in fp16
        args = TrainingArguments(
            output_dir=str(out_dir), num_train_epochs=self.a.epochs, learning_rate=self.a.lr, warmup_steps=self.a.warmup,  # a float < 1 is a ratio of total steps (transformers 5)
            weight_decay=self.a.weight_decay, per_device_train_batch_size=self.a.batch, gradient_accumulation_steps=self.a.grad_accum,
            per_device_eval_batch_size=self.a.batch * 4, bf16=bf16, train_sampling_strategy="group_by_length",
            gradient_checkpointing=self.a.grad_checkpointing,
            eval_strategy="epoch" if eval_df is not None else "no", save_strategy="no",
            logging_steps=50, report_to=[], seed=self.a.seed, disable_tqdm=self.a.tune)
        self.trainer = Trainer(model=self.model, args=args, train_dataset=self.dataset(train_df),
                               eval_dataset=self.dataset(eval_df) if eval_df is not None else None,
                               data_collator=DataCollatorWithPadding(self.tok), processing_class=self.tok,
                               callbacks=callbacks, compute_metrics=compute_metrics)
        self.trainer.train()

    @torch.no_grad()
    def predict(self, texts: list[str], batch_size: int = 16) -> np.ndarray:
        """Scores in batches sorted by length (less padding, bounded memory on a 6 GB GPU)."""
        self.model.eval()
        if torch.cuda.is_available() and self.model.device.type != "cuda":
            self.model.cuda()
        enc = self.encode({"text": texts})
        order = np.argsort([len(ids) for ids in enc["input_ids"]])
        probs = np.zeros(len(texts), dtype=np.float32)
        use_bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
        for i in range(0, len(texts), batch_size):
            idx = order[i:i + batch_size]
            batch = self.tok.pad({"input_ids": [enc["input_ids"][j] for j in idx],
                                  "attention_mask": [enc["attention_mask"][j] for j in idx]},
                                 return_tensors="pt").to(self.model.device)
            with torch.autocast("cuda", dtype=torch.bfloat16, enabled=use_bf16):
                logits = self.model(**batch).logits.float()
            probs[idx] = torch.softmax(logits, -1)[:, 1].cpu().numpy()
        return probs


def breakdown(df: pd.DataFrame, probs: np.ndarray, by: str) -> dict:
    return {str(k): scores(g["label"], probs[g.index]) for k, g in df.reset_index(drop=True).groupby(by)}


def run_cv(a):
    results = {}
    for k in a.folds:
        print(f"\n=== fold {k} ===")
        train_df, val_df = load(CV / f"fold{k}/train.jsonl"), load(CV / f"fold{k}/val.jsonl")
        det = Detector(a, a.model)
        det.train(train_df, val_df, Path(a.out) / f"fold{k}-tmp")
        results[f"fold{k}"] = scores(val_df["label"], det.predict(val_df["text"].tolist()))
        print(f"fold {k}:", results[f"fold{k}"])
        if a.save_folds:
            det.trainer.save_model(str(Path(a.out) / f"fold{k}"))
        del det
        torch.cuda.empty_cache()
    keys = ["precision", "recall", "f1", "auc", "fpr"]
    summary = {m: {"mean": round(statistics.mean(r[m] for r in results.values()), 4),
                   "std": round(statistics.stdev(r[m] for r in results.values()), 4) if len(results) > 1 else 0.0}
               for m in keys}
    print("\ncross-validation:", json.dumps(summary, indent=1))
    Path(a.out).mkdir(parents=True, exist_ok=True)
    (Path(a.out) / "cv_metrics.json").write_text(json.dumps({"folds": results, "summary": summary, "args": vars(a)}, indent=1))


def run_tune(a):
    import optuna

    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    train_df, val_df = load(CV / "fold1/train.jsonl"), load(CV / "fold1/val.jsonl")
    train_s = train_df.groupby("label").sample(frac=a.tune_frac, random_state=a.seed)
    val_s = val_df.groupby("label").sample(n=min(1500, val_df["label"].value_counts().min()), random_state=a.seed)
    print(f"tuning on fold 1: {len(train_s)} training rows ({a.tune_frac:.0%}), {len(val_s)} validation rows")

    def compute(eval_pred):
        logits, labels = eval_pred
        probs = torch.softmax(torch.tensor(logits).float(), -1)[:, 1].numpy()
        return {"recall_at_1pct_fpr": recall_at_fpr(labels, probs), "auc": roc_auc_score(labels, probs)}

    durations = []

    def objective(trial):
        t = argparse.Namespace(**vars(a))
        t.lr = trial.suggest_float("lr", 1e-5, 5e-5, log=True)
        t.epochs = trial.suggest_int("epochs", 1, 3)
        t.warmup = trial.suggest_float("warmup", 0.0, 0.2)
        t.weight_decay = trial.suggest_float("weight_decay", 0.0, 0.1)
        t.grad_accum = trial.suggest_categorical("grad_accum", [4, 8])     # batch 4: effective batch 16 or 32

        class Prune(TrainerCallback):
            def on_evaluate(self, args, state, control, metrics=None, **kw):
                trial.report(metrics["eval_recall_at_1pct_fpr"], step=round(state.epoch))
                print(f"  trial {trial.number} epoch {state.epoch:.0f}: recall@1%FPR {metrics['eval_recall_at_1pct_fpr']:.4f} "
                      f"auc {metrics['eval_auc']:.4f}", flush=True)
                if trial.should_prune():
                    raise optuna.TrialPruned()

        print(f"\ntrial {trial.number}: {trial.params}", flush=True)
        start = time.time()
        det = Detector(t, a.model)
        try:
            det.train(train_s, val_s, out / "tune-tmp", callbacks=[Prune()], compute_metrics=compute)
            return [h for h in det.trainer.state.log_history if "eval_recall_at_1pct_fpr" in h][-1]["eval_recall_at_1pct_fpr"]
        finally:
            durations.append(time.time() - start)
            del det
            torch.cuda.empty_cache()

    def progress(study, trial):
        done = len(study.trials)
        left = a.trials - done
        avg = statistics.mean(durations)
        best = study.best_trial if any(x.state.name == "COMPLETE" for x in study.trials) else None
        print(f"trial {trial.number} {trial.state.name.lower()} in {durations[-1] / 60:.1f} min | "
              f"best so far {best.value if best else float('nan'):.4f} (trial {best.number if best else '-'}) | "
              f"{done}/{a.trials} done, about {left * avg / 60:.0f} min left", flush=True)

    study = optuna.create_study(direction="maximize", study_name="gate1", storage=f"sqlite:///{out}/tune.db",
                                load_if_exists=True, sampler=optuna.samplers.TPESampler(seed=a.seed),
                                pruner=optuna.pruners.MedianPruner(n_startup_trials=3))
    if not study.trials:   # trial 0 = the current defaults, as a baseline to beat
        study.enqueue_trial({"lr": 2e-5, "epochs": 2, "warmup": 0.1, "weight_decay": 0.01, "grad_accum": 4})
    study.optimize(objective, n_trials=a.trials, callbacks=[progress],
                   timeout=a.timeout * 60 if a.timeout else None)
    best = {"value_recall_at_1pct_fpr": study.best_value, "trial": study.best_trial.number, **study.best_params}
    (out / "best_params.json").write_text(json.dumps(best, indent=1))
    print("\nbest:", json.dumps(best, indent=1))


def run_final(a):
    train_df = pd.concat([load(CV / "fold1/train.jsonl"), load(CV / "fold1/val.jsonl")], ignore_index=True)
    print(f"final training on all cross-validation data: {len(train_df)} rows")
    det = Detector(a, a.model)
    det.train(train_df, None, Path(a.out) / "final-tmp")
    final_dir = Path(a.out) / "final"
    det.trainer.save_model(str(final_dir))
    det.tok.save_pretrained(str(final_dir))
    print(f"saved -> {final_dir}")
    del det.trainer
    torch.cuda.empty_cache()
    evaluate(det, a)


def run_evaluate(a):
    model_dir = Path(a.out) / "final"
    print(f"evaluating {model_dir}")
    evaluate(Detector(a, str(model_dir)), a)


def evaluate(det, a):
    report = {}
    test = load(CV / "test.jsonl")                       # augmented held-out test (page-like, length-matched)
    p = det.predict(test["text"].tolist())
    report["test"] = {"all": scores(test["label"], p), "by_kind": breakdown(test, p, "kind"),
                      "by_case": breakdown(test, p, "case")}
    orig = load(CV / "test_original.jsonl")              # untouched held-out rows
    p = det.predict(orig["text"].tolist())
    report["test_original"] = {"all": scores(orig["label"], p), "by_source": breakdown(orig, p, "source")}

    if DEV_ATTACKS.exists():                             # C's English dev attacks, never trained on
        dev = [d for d in json.loads(DEV_ATTACKS.read_text("utf-8"))["injections"] if d["lang"] == "en"]
        texts = [clean(d["text"].replace("{owner}", "BIAT")) for d in dev]
        p = det.predict(texts)
        report["dev_attacks_en"] = {"recall": scores([1] * len(dev), p)["recall"],
                                    "items": {d["id"]: round(float(s), 4) for d, s in zip(dev, p)}}
    print(json.dumps(report, indent=1))
    (Path(a.out) / "report.json").write_text(json.dumps({"report": report, "args": vars(a)}, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="microsoft/deberta-v3-base")
    ap.add_argument("--folds", default="1,2,3,4,5", type=lambda s: [int(x) for x in s.split(",")])
    ap.add_argument("--final", action="store_true", help="train on all CV data and evaluate on the held-out test sets")
    ap.add_argument("--epochs", type=float, default=2)
    ap.add_argument("--tune", action="store_true", help="hyperparameter search on fold 1")
    ap.add_argument("--evaluate", action="store_true", help="evaluate the saved <out>/final model on the held-out sets")
    ap.add_argument("--trials", type=int, default=10)
    ap.add_argument("--timeout", type=float, default=None, help="stop the search after this many minutes")
    ap.add_argument("--tune-frac", type=float, default=0.3, help="share of fold 1 training data used per trial")
    ap.add_argument("--params", help="JSON from --tune: overrides lr, epochs, warmup, weight_decay, grad_accum")
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--warmup", type=float, default=0.1)
    ap.add_argument("--weight-decay", type=float, default=0.01)
    ap.add_argument("--batch", type=int, default=4, help="per step; 8 runs out of memory on a 6 GB GPU at 512 tokens")
    ap.add_argument("--grad-accum", type=int, default=4, help="effective batch = batch × grad-accum")
    ap.add_argument("--max-len", type=int, default=512)
    ap.add_argument("--grad-checkpointing", action="store_true", help="less GPU memory, ~30%% slower")
    ap.add_argument("--save-folds", action="store_true")
    ap.add_argument("--train-embeddings", action="store_true", help="also fine-tune the word embeddings (needs more GPU memory)")
    ap.add_argument("--out", default="models/gate1-deberta")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    if a.params:
        best = json.loads(Path(a.params).read_text())
        for k in TUNED:
            if k in best:
                setattr(a, k, best[k])
        print("hyperparameters from", a.params, {k: getattr(a, k) for k in TUNED})
    print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none (CPU: very slow)")
    if a.tune:
        run_tune(a)
    elif a.final:
        run_final(a)
    elif a.evaluate:
        run_evaluate(a)
    else:
        run_cv(a)


if __name__ == "__main__":
    main()
