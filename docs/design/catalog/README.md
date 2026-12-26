# The source of chapter 20

[../20-operation-catalog.md](../20-operation-catalog.md) is generated. Do not edit it by
hand: change the files here and run the generator.

```
python3 docs/design/catalog/gen20.py
```

It needs Python 3 and nothing else. It writes `../20-operation-catalog.md` and the two name
lists, and prints the counts. It stops with an error if a line is malformed, a name is used
twice in one registry, or a `{{placeholder}}` in the template is left unfilled.

If the chapter may have been edited by hand, check first. This writes nothing and shows the
lines a run would undo, so they can be moved into `tpl20.md` or the data files:

```
python3 docs/design/catalog/gen20.py --check
```

| File | What it is |
|---|---|
| `ops_main.txt` | The main registry, one line per operation |
| `ops_admin.txt` | The admin registry, the same format |
| `tpl20.md` | The text of the chapter. The tables of §3 and §4, the counts of §8 and the `never` lists of §6 are filled in at the `{{…}}` marks. The `person` lines that can answer `released` under a standing approval (§8) are found by the word `released_under` in their sentence |
| `gen20.py` | The generator |
| `names_main.txt`, `names_admin.txt` | Written by the generator: every name, one per line, for checking other chapters with `grep` |

## The format of a line

```
## group|What the group covers
name|effect|release|agents|lowest role|screen|One sentence.
```

| Field | Values |
|---|---|
| effect | `R` READ, `W` WRITE, `D` DANGER |
| release | `n` none, `c` confirm, `p` person, `s` confirm or person by the state of the record. `D` always has `c`, `p` or `s`, and nothing else has |
| agents | `y`, or `n:Screen:reason` for a line no agent may call. The reason is one of `credential`, `secret`, `runner`, `login`, `member`, `handoff`, `approval`, `guard`, `alone`, `viewas`, `page`, and decides the row of §6 the line is listed in. `approval` also holds the lines that give, decline, renew or resume a standing approval. `alone` holds the two switches that let the platform act alone on a site or an account ([28-running-alone.md](../28-running-alone.md) §3 and §5). An unknown reason stops the generator |
| lowest role | Viewer, Member, Admin, Owner or Signed in. In the admin registry: Support, Scoped, Admin, Owner |
| screen | A screen name from `mockups/kit/BRIEF.md` |

A field cannot contain `|`.

## After a change

Another chapter that names the operation must use the same name, effect and release. To
find them:

```
grep -n "group\.verb" docs/design/*.md
```

A name that was settled between chapters is listed in §9 of the chapter, in `tpl20.md`.
