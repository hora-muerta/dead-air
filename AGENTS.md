# La Hora Muerta: agent instructions
Read in this order before touching anything:
1. `.kiro/steering/*.md` (product, rules, tech). They are loaded automatically in Kiro.
2. `.kiro/specs/dead-air-story-engine/requirements.md` (source of truth for scope).
3. If present, `.private/MEMORIA-KIRO.md` (internal notes, not published).

Working method: spec first (requirements, design, tasks), then small verified steps. Run Kiro's
Analyze Requirements before design. Keep the story-graph property tests green.

Safety: never clone a real voice. Never add client files, keys, or internal data. Never put `.kiro`
in `.gitignore`. Update `.private/MEMORIA-KIRO.md` when you finish a task.
