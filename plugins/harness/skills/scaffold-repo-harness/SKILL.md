---
name: scaffold-repo-harness
description: >-
  Write the harness base of a new product repo, stack-neutral, in one run: router CLAUDE.md, one
  path-scoped .claude/rules file per area with its owner agent, .tasks/, .gitignore and a root
  README.md, mirroring the reference repo's layout when it is ported from one; creates only what is
  missing. A class repo uses create-class init-class-repo, an existing harness align-harness.
  Triggers on "scaffold repo harness", "init product repo", "new product repo", "harness for a new
  repo", "default harness setup", "default CLAUDE.md for a new repo", "bootstrap the harness",
  "/init", "create a CLAUDE.md for this repo".
---

# scaffold-repo-harness

The templates are `align-harness`'s ([../align-harness/templates/](../align-harness/templates/)), so a
new repo and a realigned one carry the same text. Edit the standard there, never here. Stack scaffolds
(`new-fullstack-project`) layer on top of it.

The built-in `/init` writes its own CLAUDE.md layout, which `harness-guard` rejects. In a repo with no
CLAUDE.md, run this skill instead, so the first write already passes the check.

A CLAUDE.md deleted in the working tree but still tracked in HEAD is no new repo: rebuild it from
`git show HEAD:CLAUDE.md` with its sections, order and rules, refresh only the facts disk contradicts
(the tree block, the stack versions read from the project files, the pointer table), and run
`check-constitution.py` until `fail=0`. The scaffold script's template would replace the accepted
text, so it does not run there (2026-12-14, integrations.at: the first check failed on
`pointer not found: scripts/version.py`, a folder gone since 2026-11-18; the rebuilt router passed
with `fail=0 review=0`). The check reads pointers in the router only: grep `.claude/rules/` for each
dead pointer it names in the same pass.

## 1. Read the repo, ask once for the rest

When the new repo is ported from or modeled on another repo, that repo is the reference: read its
layout and its root README before writing anything, and mirror both. Projects go where its projects
are (`src/<app>-mcp`, `src/<app>-mcp.Tests`, `src/<app>-ui`), SQL scripts where its scripts are
(`db/<project>/` at the root), and the new root `README.md` takes its README's sections. No folder,
file or section pattern the reference lacks (owner, 2026-11-17, on book-bill from integrations.at:
"db script are in the db folder like in this repo", "just like this repo -> before you invent
anything"). When the owner names no repo ("according to my standards") and the folder is empty, the
reference is the nearest repo of the same stack; the estate's Hugo sites sit at `<repo>/src/<site>/`,
so `ls -d /d/git-*/*/src/*/hugo.toml` finds them where a one-level `*/hugo.toml` finds none
(2026-11-18, praxis-sonja from house-of-hounds).

Derive from the repo first:

1. The summary: what the product is and its stack, in one to three sentences, from the README and
   the project files (`*.csproj`, `package.json`, `hugo.toml`, ...).
2. The areas: one per project folder, with its globs and an owner agent from `~/.claude/agents/`,
   `.claude/agents/` or a plugin, written `<plugin>:<agent>`
   (`api=src/api/**:dotnet-conventions:dotnet-expert`, `ui=src/ui/**:angular-conventions:angular-expert`,
   `site=src/site/**:hugo-expert`, `desktop=src/app/**:wpf-expert`).
3. The build, run and test commands of each area, as `--fact` lines for its rules file.

Then one message asks only for what the repo does not answer, with a default for each, usually the
rules only this repo has: ports the owner runs, where schema scripts live, which paths are generated.
House rules from `~/.claude/CLAUDE.md` are never listed. When nothing is missing, there is no question.

## 2. Dry run, then apply

```bash
python <this skill>/scripts/init-product-repo.py --root <repo> --summary "<sentences>" \
  --area api=src/api/**:dotnet-conventions:dotnet-expert --area ui=src/ui/**:angular-conventions:angular-expert \
  --rule "<rule>" --fact "api=<one fact for the api rules file>"
python <this skill>/scripts/init-product-repo.py ... --apply
```

`--area` splits at the first `:` after `=`, so an owner may carry its plugin. It prints `create` or
`skip` per file and ends in `created= skipped=`. An area whose owner is `hugo-expert` adds that site's
`public/` and `resources/_gen/` to `.gitignore`, anchored at the site folder, plus `.hugo_build.lock`,
as house-of-hounds and integrations.at ignore them; an unanchored `public/` would also hide an Angular
app's `public/` assets. An empty site folder then gets `hugo new site <repo>/src/<site> --format toml`,
and `hugo --source <repo>/src/<site> --minify --destination <scratch>` proves it builds.

The script writes no `README.md`. Write the root `README.md` after the apply, in the reference repo's
README shape, with what the repo holds now.

## 3. Prove it

```bash
python <align-harness>/scripts/check-constitution.py <repo>
```

A pass is `fail=0`. Fill each rules file with the area's commands, ports and conventions as the
code lands; the router `CLAUDE.md` stays at its sections.
