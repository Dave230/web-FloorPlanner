---
name: awesome-design-md
description: Locate, fetch, and apply brand DESIGN.md design system specifications from VoltAgent/awesome-design-md into a project with UX fit, accessibility, and existing UI preservation checks. Use when the user asks to pull or download DESIGN.md files from awesome-design-md, search brands or UI aesthetics in the catalog, manage local references or helper scripts under .github/skills/awesome-design-md, or drop a DESIGN.md into a project alongside AGENTS.md.
---

# awesome-design-md

## Summary

Guides an agent on how to browse, fetch, and apply brand `DESIGN.md` specifications from `VoltAgent/awesome-design-md` (`README.md` catalog and `design-md/` directory containing roughly 134 brand design system files) into a project without pulling unnecessary repository weight or breaking UX usability. It covers matching a design system to user tasks and data density, checking contrast and accessibility, protecting existing UI patterns and states, and organizing optional cached specs in `references/` or helper scripts in `scripts/`.

## When to Use

* The user wants to fetch or download specific `DESIGN.md` files from `https://github.com/voltagent/awesome-design-md`.
* The user looks for a UI style, brand token set, typography, or layout mood across the repository categories or ~134 brand entries.
* The user wants to place a `DESIGN.md` file in a target project root (or subfolder) alongside `AGENTS.md` for UI or design-agent generation.
* The user wants to organize or extend `.github/skills/awesome-design-md/` with cached specs in `references/` or fetch scripts in `scripts/`.

## Steps

1. **Inspect local resources before remote calls:** Check `.github/skills/awesome-design-md/references/` for an already-cached brand file (for example `references/<brand>-DESIGN.md`) and `.github/skills/awesome-design-md/scripts/` for an existing fetch helper script. Reusing a local reference avoids network calls and speeds up offline or repeated work. Do not preload all ~134 brand files into active context.
2. **Fetch and evaluate catalog candidates by task and data density:** Read `README.md` from `https://github.com/voltagent/awesome-design-md` (or `https://raw.githubusercontent.com/voltagent/awesome-design-md/main/README.md`) to inspect categories, brand entries, short visual descriptions, and paths under `design-md/`. Filter candidates not only by brand name or visual mood, but also by **user task** (focused editing, deep reading, monitoring, form workflows, or marketing storytelling) and **data density** (dense tables, dashboards, and multi-panel workspaces favor calm neutral surfaces, crisp spacing, and clear hierarchy over heavy decorative textures or dramatic display type). Present top options with clear UX trade-offs so the user can choose, or adapt only visual rhythm/layout patterns when a full brand identity does not fit.
3. **Fetch only the requested `DESIGN.md`:** Pull only the target file(s) under `design-md/` rather than cloning the whole repository by default. Use one of these methods based on environment and tooling:
   * **Raw URL or `curl`:** Fetch the exact path found in the catalog or repository tree from `https://raw.githubusercontent.com/voltagent/awesome-design-md/main/<path>`.
   * **GitHub CLI (`gh api`):** Query the repository contents or fetch the file content directly when `gh` is authenticated.
   * **Sparse checkout (`git sparse-checkout`):** Initialize a partial clone or sparse checkout pointed only to `design-md/<slug>` (or `design-md/<name>.md`) on `https://github.com/voltagent/awesome-design-md.git`.
   * **Helper script in `scripts/`:** If a script exists in `.github/skills/awesome-design-md/scripts/`, run or adapt it to pull the chosen file into the project or `references/`. Only perform a full `git clone` when the user explicitly requests the entire repository locally.
4. **Check accessibility and existing UI before applying:** Before writing `DESIGN.md` to the target project root (or requested folder), inspect existing CSS variables, Tailwind config, component libraries, and user-facing flows. Identify existing components, accessibility baselines, and interactive states (`default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, `error`, `empty`) that must be preserved rather than overwritten. Check color tokens and typography scales from the candidate `DESIGN.md` for sufficient text/UI contrast (WCAG alignment), legible body sizing, and clear keyboard focus indicators.
5. **Place `DESIGN.md` alongside `AGENTS.md` and document adaptations:** Write or copy the chosen specification to `DESIGN.md` in the target directory. Keep `DESIGN.md` distinct from `AGENTS.md`: `DESIGN.md` governs visual direction, tokens, colors, typography, and layout feel for UI/design generation, while `AGENTS.md` governs engineering, build, and code execution rules. Note any contrast adjustments, preserved components, or state rules needed so existing product usability is not degraded.
6. **Save optional local reference or script updates:** If the user works offline or reuses specific brands often, save a copy under `.github/skills/awesome-design-md/references/<brand>-DESIGN.md`. If a recurring fetch workflow is needed, keep a small script in `.github/skills/awesome-design-md/scripts/` instead of repeating ad-hoc commands.
7. **Verify output integrity:** Confirm the destination `DESIGN.md` exists, is non-empty Markdown, and contains actual design tokens or visual rules rather than an HTML page or `404` error.

## Gotchas

* **No upstream `SKILL.md`:** `VoltAgent/awesome-design-md` provides `DESIGN.md` specifications and a `README.md` index; it does not include a native `SKILL.md`. Do not fail or block waiting for an upstream `SKILL.md`.
* **Slug and path casing mismatches:** Display names in `README.md` do not always match directory or file casing under `design-md/`. Always confirm the exact path before fetching.
* **HTML instead of Markdown:** A failed fetch or unauthenticated HTML response can look like text on first glance. Check that the downloaded file starts with Markdown content (such as `#` or `---`) and describes design rules.
* **Context bloat from ~134 files:** Loading many brand specs at once wastes context and blurs design tokens. Load only the single `DESIGN.md` relevant to the active UI task.
* **Landing-page aesthetics hurting dense apps:** Brand styles tuned for hero marketing pages or bold art direction can lower readability or contrast in data-heavy tools. Verify WCAG contrast, focus visibility, and all interactive/empty/error UI states before adopting tokens wholesale.
* **Overwriting established UX patterns:** Do not replace working project components or familiar workflows blindly; adapt only the tokens and visual rules that improve the target task while keeping existing components and states intact.
