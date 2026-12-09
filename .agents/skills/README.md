# Vendored agent skills

Text-only copies of upstream agent skills for Cursor agents working in this repo.
Each skill directory contains `SKILL.md`, the reference Markdown that skill links to, and the upstream `LICENSE` when the upstream repo ships one.
Scripts (`.js`, `.ts`, `.mjs`, `.cjs`, `.sh`, `.py`, and shell launchers), binaries, hooks, `package.json`, and plugin manifests are not included.
Where a `SKILL.md` tells the agent to run an excluded script, that instruction is left unchanged.

deslop and any skill that edits files should only run on a dedicated branch with Rohan's yes.

Pins are full commit SHAs. `vercel-labs/agent-skills` and `obra/superpowers` are the default-branch HEAD recorded at vendoring time. The other repos are the commits named in the vendoring request.

| Skill | Upstream repo | Path | Commit | License | Excluded |
| --- | --- | --- | --- | --- | --- |
| `deslop` | `cursor/plugins` | `cursor-team-kit/skills/deslop` | `faa9c56d0f8034ef75948c7f0dc411ff2d950251` | MIT | nothing |
| `thermo-nuclear-code-quality-review` | `cursor/plugins` | `thermos/skills/thermo-nuclear-code-quality-review` | `faa9c56d0f8034ef75948c7f0dc411ff2d950251` | MIT | nothing |
| `create-verification-skill` | `cursor/plugins` | `pstack/skills/create-verification-skill` | `faa9c56d0f8034ef75948c7f0dc411ff2d950251` | MIT | nothing |
| `ponytail` | `DietrichGebert/ponytail` | `skills/ponytail` | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` | MIT | nothing |
| `ponytail-review` | `DietrichGebert/ponytail` | `skills/ponytail-review` | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` | MIT | nothing |
| `ponytail-audit` | `DietrichGebert/ponytail` | `skills/ponytail-audit` | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` | MIT | nothing |
| `react-best-practices` | `vercel-labs/agent-skills` | `skills/react-best-practices` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | MIT (declared in SKILL.md and README; no LICENSE file upstream) | metadata.json, README.md, rules/_sections.md, rules/_template.md (not linked from SKILL.md). No upstream LICENSE file to copy. Three links in AGENTS.md use `./<rule>.md`; upstream already does, and those files live in `rules/`. Text unchanged |
| `verification-before-completion` | `obra/superpowers` | `skills/verification-before-completion` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | nothing |
| `afk` | `jakubkrehel/skills` | `skills/afk` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-accessibility` | `jakubkrehel/skills` | `skills/better-accessibility` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-colors` | `jakubkrehel/skills` | `skills/better-colors` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-interface` | `jakubkrehel/skills` | `skills/better-interface` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-layout` | `jakubkrehel/skills` | `skills/better-layout` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-motion` | `jakubkrehel/skills` | `skills/better-motion` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-typography` | `jakubkrehel/skills` | `skills/better-typography` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-ui` | `jakubkrehel/skills` | `skills/better-ui` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `better-writing` | `jakubkrehel/skills` | `skills/better-writing` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `break` | `jakubkrehel/skills` | `skills/break` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `build-design` | `jakubkrehel/skills` | `skills/build-design` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `explain-interface` | `jakubkrehel/skills` | `skills/explain-interface` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `interface-review` | `jakubkrehel/skills` | `skills/interface-review` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `state-machine` | `jakubkrehel/skills` | `skills/state-machine` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `upskill` | `jakubkrehel/skills` | `skills/upskill` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `variant` | `jakubkrehel/skills` | `skills/variant` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | plugin manifests: agents/openai.yaml |
| `viewport-audit` | `jakubkrehel/skills` | `skills/viewport-audit` | `185cb53a3035d48212cb9b553770400c89e249f3` | MIT | measure.js, sweep.mjs, and agents/openai.yaml. browsers.md (linked from SKILL.md) tells the agent to run measure.js and sweep.mjs; that text is unchanged |
| `animate` | `emilkowalski/skills` | `skills/animate` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `animate-expo` | `emilkowalski/skills` | `skills/animate-expo` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `animation-performance` | `emilkowalski/skills` | `skills/animation-performance` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `animation-vocabulary` | `emilkowalski/skills` | `skills/animation-vocabulary` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `apple-design` | `emilkowalski/skills` | `skills/apple-design` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `ask-emil` | `emilkowalski/skills` | `skills/ask-emil` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `ask-sonner` | `emilkowalski/skills` | `skills/ask-sonner` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `break-ui` | `emilkowalski/skills` | `skills/break-ui` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `choreograph` | `emilkowalski/skills` | `skills/choreograph` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `emil-design-eng` | `emilkowalski/skills` | `skills/emil-design-eng` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `find-animation-opportunities` | `emilkowalski/skills` | `skills/find-animation-opportunities` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `fix-layout-shift` | `emilkowalski/skills` | `skills/fix-layout-shift` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | scripts/shifts.cjs and Untitled. SKILL.md tells the agent to run scripts/shifts.cjs (node shifts.cjs); that text is unchanged |
| `gestures` | `emilkowalski/skills` | `skills/gestures` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `improve-animations` | `emilkowalski/skills` | `skills/improve-animations` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `learn-taste` | `emilkowalski/skills` | `skills/learn-taste` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `mobile-native` | `emilkowalski/skills` | `skills/mobile-native` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `pick-ui-library` | `emilkowalski/skills` | `skills/pick-ui-library` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `prototype` | `emilkowalski/skills` | `skills/prototype` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `remove-animations` | `emilkowalski/skills` | `skills/remove-animations` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `review-animations` | `emilkowalski/skills` | `skills/review-animations` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `write-swift` | `emilkowalski/skills` | `skills/write-swift` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | MIT | nothing |
| `impeccable` | `pbakaus/impeccable` | `.agents/skills/impeccable` | `fc0f3c83518e0abe00ea49711196d39d43f7133e` | Apache-2.0 | scripts/ (launcher, impeccable.cmd, browser JS, JSON data) and agents/*.toml plus agents/openai.yaml; repo engine, hook implementation, and install script were not copied. SKILL.md still tells the agent to run scripts/impeccable and scripts/impeccable.cmd; that text is unchanged. NOTICE.md is included for Apache-2.0 attribution of reference/ios.md and reference/android.md |
