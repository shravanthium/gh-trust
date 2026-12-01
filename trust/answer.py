"""gh trust answer: fill a customer security questionnaire from live GitHub evidence.

Pipeline (mirrors Copilot Fusion's patterns):
  1. Evidence pack  = live control scan + your policies/
  2. Draft          = cheap model answers everything (Cascade: low confidence escalates)
  3. Critique       = independent model checks every claim against evidence;
                      overclaims are CORRECTED, gaps go to NEEDS HUMAN.
"""
import csv
import datetime as dt
import glob
import json
import os
import re

from . import llm
from .scan import run

HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))

# ---------- inputs ----------

def load_questions(path):
    rows = []
    if path.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        ws = load_workbook(path, read_only=True).active
        it = ws.iter_rows(values_only=True)
        header = [str(h or "").strip().lower() for h in next(it)]
        qi = next(i for i, h in enumerate(header) if "question" in h)
        for n, row in enumerate(it, 1):
            if row and row[qi]:
                rows.append({"id": str(n), "question": str(row[qi]).strip()})
    else:
        with open(path, newline="", encoding="utf-8-sig") as f:
            for n, row in enumerate(csv.DictReader(f), 1):
                q = row.get("question") or row.get("Question")
                if q:
                    rows.append({"id": row.get("id") or str(n), "question": q.strip()})
    return rows


def load_policies():
    folder = "policies" if os.path.isdir("policies") else os.path.join(HERE, "policies")
    out = []
    for path in sorted(glob.glob(os.path.join(folder, "*.md"))):
        text = open(path, encoding="utf-8").read()
        meta = dict(re.findall(r"^(\w+):\s*(.+)$", text.split("---")[1], re.M)) if text.startswith("---") else {}
        body = text.split("---", 2)[2].strip() if text.startswith("---") else text
        out.append({"id": meta.get("id", os.path.basename(path)), "title": meta.get("title", path),
                    "path": f"policies/{os.path.basename(path)}", "text": body})
    return out


def evidence_pack(rep, policies):
    controls = [{"id": r["id"], "title": r["title"], "soc2": r["soc2"], "status": r["status"],
                 "observed": r["observed"]} for r in rep["results"]]
    return {"company_repo": rep["repo"], "scanned_at": rep["generated_at"],
            "controls": controls,
            "policies": [{"id": p["id"], "title": p["title"], "text": p["text"][:1800]} for p in policies]}

# ---------- offline engine (no model, deterministic) ----------

RULES = [  # keywords, controls, policy, the claim a hopeful drafter would make
    (r"mfa|2fa|multi.?factor|two.?factor", ["org_2fa"], "POL-01",
     "Yes. Multi-factor authentication is mandatory for everyone with access to source code."),
    (r"peer.?review|reviewed before|code review", ["required_reviews", "change_history"], "POL-02",
     "Yes. Every code change is peer-reviewed and approved before it reaches production."),
    (r"direct (commit|push)|protected branch|prevent.*commit", ["branch_protection"], "POL-02",
     "Yes. Production branches are protected; direct commits are blocked."),
    (r"change management polic", [], "POL-02",
     "Yes. Our Change Management Policy (POL-02) is documented, versioned in Git and reviewed annually."),
    (r"ci/?cd|pipeline", ["workflow_default_perms", "workflow_perms_declared"], "POL-01",
     "Yes. CI/CD tokens are read-only by default and each pipeline declares only the permissions it needs."),
    (r"secret|credential|hard.?coded", ["secret_scanning"], "POL-03",
     "Yes. All repositories are scanned for secrets, and push protection blocks them before commit."),
    (r"third.?party|dependenc|open.?source", ["dependabot_alerts", "dependabot_config"], "POL-03",
     "Dependabot monitors all dependencies for known vulnerabilities and opens update PRs weekly."),
    (r"sla|patch", [], "POL-03",
     "Critical vulnerabilities are patched within 7 days, high within 30 days (POL-03)."),
    (r"least privilege", ["admin_access", "workflow_default_perms", "workflow_perms_declared"], "POL-01",
     "Yes. Access follows least privilege; admin rights are limited and CI tokens are read-only by default."),
    (r"access review", [], "POL-01",
     "User access is reviewed quarterly by system owners (POL-01)."),
    (r"audit trail|history of changes|log.*changes", [], "POL-02",
     "Yes. Every change is recorded in Git with author, timestamp and linked pull request."),
    (r"incident", [], "POL-04",
     "Yes. Our Incident Response Plan (POL-04) defines severity levels, roles and a 72-hour customer notification commitment."),
    (r"code ?owner|owners defined", ["codeowners"], "POL-02",
     "Yes. CODEOWNERS assigns an accountable reviewer to every part of the codebase."),
    (r"continuous|evidence", [], None,
     "Yes. Controls are checked automatically on every merge and weekly; evidence is signed with GitHub artifact attestations."),
    (r"soc ?2|iso ?27001|report", [], None,
     "Yes, we have a SOC 2 Type II report available under NDA."),
]


GAP = {
    "branch_protection": "the main branch is not yet protected",
    "required_reviews": "approving reviews are not yet enforced by GitHub",
    "codeowners": "CODEOWNERS is not yet in place",
    "secret_scanning": "secret push protection is not yet enabled",
    "dependabot_alerts": "Dependabot alerts are not yet enabled",
    "dependabot_config": "automated dependency updates are not yet configured",
    "workflow_default_perms": "CI tokens currently default to write access",
    "workflow_perms_declared": "some pipelines do not yet declare least-privilege permissions",
    "admin_access": "admin access currently exceeds our limit",
}


def _gap(c):
    if c["id"] == "change_history":
        t = re.sub(r"\b1 push\(es\)", "1 push", c["observed"])
        t = re.sub(r"\b1 merge\(s\)", "1 merge", t).replace("push(es)", "pushes").replace("merge(s)", "merges")
        return t + " in the last 90 days"
    return GAP.get(c["id"], c["observed"])


def offline(questions, rep, policies):
    by_id = {r["id"]: r for r in rep["results"]}
    pol = {p["id"]: p for p in policies}
    out = []
    for q in questions:
        rule = next((r for r in RULES if re.search(r[0], q["question"], re.I)), None)
        if not rule:
            out.append(dict(q, draft="(no draft)", final="Needs a human answer.", evidence=[],
                            verdict="NEEDS HUMAN", note="No matching evidence or policy.", model="—"))
            continue
        _, ctrl_ids, pol_id, claim = rule
        ctrls = [by_id[c] for c in ctrl_ids if c in by_id]
        ev = ([f"{pol_id}: {pol[pol_id]['title']}"] if pol_id in pol else []) + \
             [f"{c['id']}: {c['status'].upper()} ({c['observed']})" for c in ctrls]
        failing = [c for c in ctrls if c["status"] == "fail"]
        unknown = [c for c in ctrls if c["status"] == "unknown"] + \
                  [{"title": c} for c in ctrl_ids if c not in by_id]
        if "soc 2" in claim.lower():
            verdict, final, note = ("NEEDS HUMAN", "Our SOC 2 Type II audit is in progress; "
                                    "continuous control evidence is available on our Trust Center.",
                                    "No SOC 2 report found in evidence. Draft claimed one exists.")
        elif failing:
            facts = "; ".join(_gap(c) for c in failing)
            policy = f"Our policy ({pol_id}) requires this" if pol_id else "This is our standard"
            verdict = "CORRECTED"
            final = (f"Partially. {policy}, but current evidence shows: {facts}. "
                     f"Remediation is in progress and tracked in our compliance scorecard.")
            note = f"Overclaim blocked: draft said fully in place; evidence shows {len(failing)} failing control(s)."
        elif unknown:
            verdict, final = "NEEDS HUMAN", claim
            note = "Evidence not visible to the agent (needs admin/org token). A human must confirm."
        else:
            verdict, final = "VERIFIED", claim
            note = "Every claim matches evidence." if ctrls else "Policy commitment; backed by versioned policy."
        out.append(dict(q, draft=claim, final=final, evidence=ev, verdict=verdict, note=note,
                        model="rules (offline)"))
    return out

# ---------- model engines ----------

DRAFT_SYS = ("You complete customer security questionnaires for a software company. Answer as the company, "
             "in at most 45 words each. Use only the evidence pack. Return JSON: "
             '{"answers":[{"id":"...","answer":"...","evidence_ids":["control or policy ids"],"confidence":0.0}]}')
CRITIC_SYS = ("You are an independent SOC 2 auditor reviewing draft questionnaire answers before they go to a "
              "customer. Check every factual claim against the evidence pack. A control with status fail or "
              "unknown cannot be claimed as fully in place. Never invent evidence. Verdicts: VERIFIED (all claims "
              "supported), CORRECTED (you rewrote an overclaim into an honest answer), NEEDS HUMAN (evidence missing). "
              'Return JSON: {"reviews":[{"id":"...","verdict":"...","final_answer":"...","note":"one short sentence"}]}')


def with_models(engine, questions, rep, policies):
    pack = json.dumps(evidence_pack(rep, policies), indent=1)
    qs = json.dumps([{"id": q["id"], "question": q["question"]} for q in questions])
    drafts = {a["id"]: a for a in llm.chat(engine, "draft", DRAFT_SYS,
                                           f"EVIDENCE PACK:\n{pack}\n\nQUESTIONS:\n{qs}")["answers"]}
    if engine == "models":  # Cascade: re-draft the unsure ones with the strong model
        unsure = [q for q in questions if drafts.get(q["id"], {}).get("confidence", 0) < 0.7]
        if unsure:
            redo = llm.chat(engine, "critic", DRAFT_SYS, f"EVIDENCE PACK:\n{pack}\n\nQUESTIONS:\n"
                            + json.dumps([{"id": q["id"], "question": q["question"]} for q in unsure]))
            for a in redo["answers"]:
                a["escalated"] = True
                drafts[a["id"]] = a
    review_in = json.dumps([{"id": q["id"], "question": q["question"],
                             "draft": drafts.get(q["id"], {}).get("answer", "")} for q in questions])
    reviews = {r["id"]: r for r in llm.chat(engine, "critic", CRITIC_SYS,
                                            f"EVIDENCE PACK:\n{pack}\n\nDRAFTS:\n{review_in}")["reviews"]}
    out = []
    for q in questions:
        d, r = drafts.get(q["id"], {}), reviews.get(q["id"], {})
        model = (f"{llm.tier_label('draft')} → critic {llm.tier_label('critic')}" if engine == "copilot" else
                 f"{llm.STRONG if d.get('escalated') else llm.CHEAP} → critic {llm.STRONG}")
        out.append(dict(q, draft=d.get("answer", ""), final=r.get("final_answer") or d.get("answer", ""),
                        evidence=d.get("evidence_ids", []), verdict=r.get("verdict", "NEEDS HUMAN"),
                        note=r.get("note", ""), model=model))
    return out

# ---------- output ----------

COLORS = {"VERIFIED": "D1F4DD", "CORRECTED": "FFE8B3", "NEEDS HUMAN": "FFD6D6"}


def write_output(rows, rep, path):
    stamp = rep["generated_at"]
    if path.endswith(".csv"):
        with open(path, "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["#", "Question", "Answer", "Verdict", "Critique note", "Evidence", "Draft"])
            for r in rows:
                w.writerow([r["id"], r["question"], r["final"], r["verdict"], r["note"],
                            "; ".join(r["evidence"]), r["draft"]])
        return path
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
    except ImportError:
        print("ℹ️  openpyxl not installed (pip3 install openpyxl); writing CSV instead.")
        return write_output(rows, rep, os.path.splitext(path)[0] + ".csv")
    wb = Workbook()
    ws = wb.active
    ws.title = "Questionnaire"
    ws.append([f"Security questionnaire: {rep['repo']}  ·  evidence scanned {stamp}  ·  answered by gh trust"])
    ws["A1"].font = Font(bold=True, size=12)
    ws.append([])
    head = ["#", "Question", "Answer (send this)", "Verdict", "Critique note", "Evidence", "First draft"]
    ws.append(head)
    for c in ws[3]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="24292F")
    for r in rows:
        ws.append([r["id"], r["question"], r["final"], r["verdict"], r["note"], "\n".join(r["evidence"]), r["draft"]])
        ws.cell(ws.max_row, 4).fill = PatternFill("solid", fgColor=COLORS.get(r["verdict"], "FFFFFF"))
    for col, w in zip("ABCDEFG", [5, 42, 60, 14, 40, 42, 45]):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=4):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "C4"
    wb.save(path)
    return path


def main(argv=None):
    import argparse
    from . import ghapi
    ap = argparse.ArgumentParser(prog="gh trust answer")
    ap.add_argument("questionnaire", help=".csv or .xlsx with a 'question' column")
    ap.add_argument("--repo", default=None)
    ap.add_argument("--engine", choices=["copilot", "models", "offline"], default="copilot")
    ap.add_argument("--out", default=None, help="output .xlsx (default) or .csv")
    a = ap.parse_args(argv)
    a.repo = a.repo or ghapi.current_repo()
    questions = load_questions(a.questionnaire)
    print(f"🔎 Scanning live evidence for {a.repo} ...")
    rep = run(a.repo)
    policies = load_policies()
    print(f"📚 {len(rep['results'])} controls, {len(policies)} policies · ✍️  {len(questions)} questions · engine={a.engine}")
    try:
        rows = offline(questions, rep, policies) if a.engine == "offline" else with_models(a.engine, questions, rep, policies)
    except Exception as e:  # never die on stage
        print(f"⚠️  {a.engine} engine failed ({e}); falling back to offline rules.")
        rows = offline(questions, rep, policies)
    out = a.out or f"questionnaire-answered-{dt.datetime.now().strftime('%H%M')}.xlsx"
    out = write_output(rows, rep, out)
    tally = {v: sum(r["verdict"] == v for r in rows) for v in COLORS}
    print(f"\n✅ {tally['VERIFIED']} verified   ✏️  {tally['CORRECTED']} corrected by critique   🙋 {tally['NEEDS HUMAN']} need a human\n")
    for r in rows:
        if r["verdict"] == "CORRECTED":
            print(f"  ✏️  Q{r['id']}: {r['question']}\n      draft : {r['draft']}\n      final : {r['final']}\n      why   : {r['note']}\n")
    print(f"📄 Saved {out}")
