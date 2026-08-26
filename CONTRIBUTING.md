# Contributing

## Before code

Two rules carry more weight here than style:

**No finding ships without a hand check.** Every positive result must be opened in
a browser and confirmed before it is reported. The cost of a wrong accusation
falls on the brand receiving it, not on us. Six of eight findings in the second
sweep did not survive this check.

**Absence of observation is not observation of absence.** A page that failed to
load is not a clean page; a registrant field that came back empty is not a changed
owner; a smaller candidate set is not a smaller world. Four separate defects in
this codebase came from breaking that rule, and each is now a test.

## Workflow

```bash
npm test           # must be green before and after
npm run typecheck
```

- Tests first. Write the failing test, watch it fail for the right reason, then
  write the minimal code that passes.
- One behaviour per test, named for the behaviour.
- Comments explain **why**, never what. If a rule exists because of a specific
  false positive, name it and give the number it cost.
- Pure modules over classes. Anything that needs a test should not live in a CLI
  or a server handler — if it does, move it out first. The grouping logic hid a
  zeroed counter for a whole round precisely because it lived in the CLI.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/):

```
feat(discovery): recognise parking pages by title
fix(diferenca): a smaller candidate set is not a domain that died
docs(readme): document why results are not published
test(desvio): cover the dropped-letter case
```

Types in use: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`.

## What not to commit

Scan results, screenshots of third-party sites, outreach drafts, and anything
naming an identifiable person. `.gitignore` covers the known paths; if you add a
new output location, add it there in the same commit.
