#!/usr/bin/env python3
"""Write the flow diagrams to screens/flows/.

  python3 flowgen/gen.py            all twelve
  python3 flowgen/gen.py FlowLoop   one
"""
import importlib, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "screens" / "flows"
sys.path.insert(0, str(HERE))

NAMES = ["FlowLoop", "FlowOnboarding", "FlowDraftToPlacement", "FlowRelease", "FlowRunsAlone", "FlowNotice",
         "FlowOutreach", "FlowBrowser", "FlowAgentSignIn", "FlowSampling", "FlowLearning", "FlowArchitecture"]


def main():
    want = sys.argv[1:] or NAMES
    bad = False
    for name in want:
        try:
            mod = importlib.import_module("d_" + name)
        except ModuleNotFoundError:
            print(f"{name}: not written yet")
            continue
        d = mod.build()
        d.sheet = NAMES.index(name) + 1
        d.sheets = len(NAMES)
        html = d.render()
        probs = d.check()
        hard = [p for p in probs if not p.startswith("note:")]
        for p in probs:
            print(f"  {name}: {p}")
        bad = bad or bool(hard)
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f"{name}.html").write_text(html)
        print(f"{name}: {d.w} x {d.h}, {len(d.cards)} cards, {len(d.edges)} edges, {len(hard)} problems")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
