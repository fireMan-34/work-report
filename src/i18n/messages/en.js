// English copy; keys must stay identical to zh-CN.js
module.exports = {
  "cli.description": "Global work log tool: Git tracking + work notes + daily reports",
  "cli.option.lang": "Output language: zh-CN / en (default zh-CN, overrides WORK_REPORT_LANG)",
  "cli.helpDaily":
    "\nDaily paths:\n" +
    '  1. Record a note: work-report note add "today\'s work"\n' +
    "  2. Track a project: work-report git add\n" +
    "  3. Generate a report: work-report report\n" +
    "\nExamples:\n" +
    "  $ work-report identity add Alice alice@example.com\n" +
    "  $ work-report identity bind 1\n" +
    "  $ work-report whoami\n",

  "common.errorPrefix": "❌ {message}",
  "common.error.unsupportedLocale": "❌ Unsupported language: {value} (available: zh-CN / en)",

  "git.argument.action": "Action: add / remove / list / clear",
  "git.description": "Track the Git project in the current path | stop tracking it",
  "git.option.yes": "Skip confirmation when clearing tracked projects",
  "git.confirmClear": "Clear all tracked Git projects? (y/N) ",
  "git.error.notRepo": "❌ The current directory is not a Git project!",
  "git.alreadyTracked": "⚠️  This project is already tracked",
  "git.added": "✅ Now tracking Git project: ",
  "git.notTracked": "⚠️  This project is not tracked",
  "git.removed": "✅ Stopped tracking Git project: ",
  "git.listTitle": "Tracked Git projects:",
  "git.list.columns": "Path | Identity | Source",
  "git.list.identityNone": "Not configured",
  "git.list.source.binding": "Repo binding",
  "git.list.source.default": "Default identity",
  "git.list.source.config": "Project config",
  "git.list.source.all": "All authors",
  "git.list.source.none": "Not configured",
  "git.error.needYes": "❌ Clearing tracked projects in a non-interactive shell requires --yes",
  "git.clearCancelled": "⚠️  Cancelled clearing tracked projects",
  "git.cleared": "✅ Cleared all tracked Git projects",
  "git.error.invalidAction": "❌ Invalid action! Only add / remove / list are supported",

  "note.argument.action": "Action: add / remove / list",
  "note.argument.content": "Note content (required for add, multiple words allowed)",
  "note.description": 'Work notes: add "content" | remove <index> | list',
  "note.error.requireContent": '❌ Please provide note content: work-report note add "today\'s work"',
  "note.added": "✅ Note added!",
  "note.error.invalidIndex": "❌ Invalid index! Run work-report note list first",
  "note.removed": "✅ Removed note: {content} ({date} {time})",
  "note.empty": "📝 No work notes yet",
  "note.listTitle": "📝 All work notes:",
  "note.error.invalidAction": "❌ Invalid action! Only add / remove / list are supported",

  "identity.description":
    "Manage identities: list / add / use / bind / whoami (no arguments starts interactive binding)",
  "identity.list.description": "List all identities",
  "identity.list.empty": "📝 No identities yet",
  "identity.listTitle": "Identities:",
  "identity.list.item": "{index}. {identity} ({id}){marker}",
  "identity.list.defaultMark": " (default)",
  "identity.add.description": "Add an identity; the first identity is never made default automatically",
  "identity.add.argument.name": "Identity name",
  "identity.add.argument.email": "Email (optional, used for exact matching)",
  "identity.add.added": "✅ Identity added: {identity} ({id})",
  "identity.add.error.nameRequired": "❌ Please provide an identity name",
  "identity.add.error.emailInvalid": "❌ Invalid email: {email}",
  "identity.add.error.duplicate": "❌ Identity already exists: {identity}",
  "identity.use.description": "Set the default identity",
  "identity.use.argument.target": "Identity id or index from list",
  "identity.use.used": "✅ Default identity set to {identity}",
  "identity.use.error.notFound": "❌ Identity not found: {target}",
  "identity.bind.description":
    "Bind the current repository to identities; no arguments starts interactive selection",
  "identity.bind.argument.targets": "Identity id or index; multiple allowed",
  "identity.bind.option.remove": "Remove bindings from the current repository",
  "identity.bind.bound": "✅ Current repository bound to: {identities}",
  "identity.bind.removed": "✅ Removed binding from the current repository: {identities}",
  "identity.bind.removedAll": "✅ Removed all bindings from the current repository",
  "identity.bind.error.notFound": "❌ Identity not found: {target}",
  "identity.whoami.description": "Show the identity source for the current repository",
  "identity.whoami.source": "Identity source: {source}",
  "identity.whoami.authors": "Authors: {authors}",
  "identity.whoami.ids": "Identity IDs: {ids}",
  "identity.whoami.none": "Authors: not configured",
  "identity.whoami.all": "Authors: all authors",
  "identity.flow.nonTTY":
    "❌ Non-interactive environment; use work-report identity bind <id|index>",
  "identity.flow.noIdentities":
    "⚠️  No identities yet; run work-report identity add <name> [email] first",
  "identity.flow.currentBinding": "Current repository is bound to: {identity}",
  "identity.flow.confirmSingle": "Bind {identity} to the current repository? (y/N) ",
  "identity.flow.choose": "Select the identity index to bind (q to cancel): ",
  "identity.flow.bound": "✅ Bound {identity} to the current repository",
  "identity.flow.cancelled": "⚠️  Cancelled",
  "identity.flow.invalid": "❌ Invalid input, please retry ({remaining} attempts left)",
  "identity.flow.tooManyAttempts": "❌ Too many invalid attempts; cancelled",
  "identity.flow.interrupted": "⚠️  Interrupted",

  "report.argument.period": "Report period: {usage} (defaults to today)",
  "report.description": "Generate a daily, weekly or monthly report and copy it to the clipboard",
  "report.option.since": "Start date (YYYY-MM-DD); cannot be combined with the period argument",
  "report.option.until": "End date (YYYY-MM-DD); cannot be combined with the period argument",
  "report.option.noClipboard": "Print the report without copying it to the clipboard",
  "report.option.stdout": "Print plain report text only: no separators, no clipboard",
  "report.option.showNoise": "Include folded noise (empty commits / redundant merges / duplicates / snapshots)",
  "report.option.noClassify": "Disable noise detection and list raw commits",
  "report.option.view": "Output view: plain / im / weekly (default: plain)",
  "report.option.json": "Output schemaVersion 1 JSON (implies --stdout and --no-clipboard; cannot be combined with --view)",
  "report.option.template": "Render the report with the named template (cannot be combined with --json or --view)",
  "report.option.format": "Template output format: text / json / yaml (default: text)",
  "report.helpExamples":
    "\nExamples:\n" +
    "  $ work-report report                          Today's report (default)\n" +
    "  $ work-report report yesterday                Yesterday's report\n" +
    "  $ work-report report week                     This week's report\n" +
    "  $ work-report report month                    This month's report\n" +
    "  $ work-report report 2026-12-15               A specific day\n" +
    "  $ work-report report 2026-12-01..2026-12-07   A date range\n" +
    "  $ work-report report --since 2026-12-01 --until 2026-12-07\n" +
    "  $ work-report report week --no-clipboard      Print only, skip the clipboard\n" +
    "  $ work-report report week --show-noise        Include empty/redundant/duplicate/snapshot commits\n" +
    "  $ work-report report week --no-classify       Disable noise detection, list raw commits\n" +
    "\n" +
    "Note: commits are filtered by committer date, so rebasing moves them to new dates.\n" +
    "Noise detection is heuristic: a conflict resolved by taking one side cannot be told apart\n" +
    "from a clean merge, and squash/rebase leaves no reliable signal, so both are kept by default.\n" +
    "See DEFAULT_SNAPSHOT_RULES in src/domain/classify.js for the snapshot allowlist.\n",
  "report.clipboardTimeout": "Clipboard write timed out",
  "report.classifySkipped": "Noise detection skipped for this project, listing raw commits: {path} ({reason})",
  "report.identityFailed": "Could not resolve project identity, counting all authors: {path} ({reason})",
  "report.projectSkipped": "Skipped project: {path} ({reason})",
  "report.foldedHint": {
    one: "Folded {count} noise item: {summary} (use work-report report --show-noise to view)",
    other: "Folded {count} noise items: {summary} (use work-report report --show-noise to view)",
  },
  "report.subject.empty": "（No subject）",
  "report.note.line": "Non-code work: {content}",
  "report.emptyToday": "No work records for today",
  "report.emptyRange": "No work records for {range}",
  "report.emptyNextStep":
    'Next: work-report note add "today\'s work", or work-report git add to track a project',
  "report.copied": "✅ Report copied to the clipboard! Paste it anywhere",
  "report.error.copyFailed": "Failed to copy to the clipboard: {message}",
  "report.error.copyFailedHint":
    "Retry, or use work-report report --no-clipboard and copy the terminal output",
  "report.error.unsupportedPeriod": "Supported periods: {usage}",
  "report.error.invalidView": "❌ Unsupported view: {value} (choose from: plain / im / weekly)",
  "report.error.jsonViewConflict": "❌ --json cannot be combined with --view",
  "report.error.jsonTemplateConflict": "❌ --json cannot be combined with --template",
  "report.error.viewTemplateConflict": "❌ --view cannot be combined with --template",
  "report.error.formatNeedsTemplate": "❌ --format can only be used together with --template",
  "report.error.invalidFormat": "❌ Unsupported template format: {value} (choose from: text / json / yaml)",
  "report.im.title.day": "{date} Daily Report",
  "report.im.title.range": "{start} ~ {end} Work Log",
  "report.weekly.summary": "{days} {daysUnit} with records: {notes} {notesUnit}, {commits} {commitsUnit}",
  "report.weekly.daysUnit": { one: "day", other: "days" },
  "report.weekly.notesUnit": { one: "note", other: "notes" },
  "report.weekly.commitsUnit": { one: "commit", other: "commits" },
  "report.weekday.1": "Mon",
  "report.weekday.2": "Tue",
  "report.weekday.3": "Wed",
  "report.weekday.4": "Thu",
  "report.weekday.5": "Fri",
  "report.weekday.6": "Sat",
  "report.weekday.7": "Sun",

  "template.description": "Manage templates: list, show, validate, create, import, rename, remove and edit",
  "template.helpExamples":
    "\nExamples:\n" +
    "  $ work-report report template list\n" +
    "  $ work-report report template show daily\n" +
    "  $ work-report report template validate daily\n" +
    "  $ work-report report template new my-daily\n" +
    "  $ work-report report template add my-daily ./my-daily.tmpl --force\n" +
    "  $ work-report report template remove my-daily --yes\n" +
    "  $ work-report report template edit my-daily\n",
  "template.argument.name": "Template name (lowercase letters, digits and hyphens, up to 32)",
  "template.argument.target": "New template name",
  "template.argument.file": "Template file to import",
  "template.option.force": "Overwrite an existing template with the same name",
  "template.option.yes": "Skip the removal confirmation (required in non-interactive environments)",
  "template.option.forceRemove": "Hidden alias of --yes for existing scripts",
  "template.list.description": "List project, global and builtin templates",
  "template.list.title": "Templates:",
  "template.list.empty": "No templates yet",
  "template.list.item": "  {name} ({source})",
  "template.list.shadowed": " (shadowed by {source})",
  "template.show.description": "Print the raw template content",
  "template.show.header": "# {name} ({source}): {path}",
  "template.validate.description": "Validate template syntax and field paths",
  "template.validate.diagnostic": "Line {line}, column {column}: {message}",
  "template.validate.failed": "❌ Template validation failed: {name} ({count} issues)",
  "template.validate.ok": "✅ Template is valid: {name} (each {each} / if {if} / i18n {i18n})",
  "template.create.description": "Create a template skeleton in the project scope",
  "template.create.created": "✅ Created template: {name} ({path})",
  "template.import.description": "Import an external file as a template",
  "template.import.imported": "✅ Imported template: {name} ({path})",
  "template.rename.description": "Rename a template",
  "template.rename.renamed": "✅ Renamed template: {from} → {to}",
  "template.remove.description": "Remove a template; --yes is required in non-interactive environments, builtin templates are read-only",
  "template.remove.removed": "✅ Removed template: {name}",
  "template.remove.confirm": "Remove template {name}? (y/N) ",
  "template.remove.confirmRequired": "❌ Removing a template in a non-interactive environment requires --yes",
  "template.remove.cancelled": "⚠️  Removal cancelled",
  "template.edit.description": "Edit a template in the editor and install it after validation",
  "template.edit.draft": "Draft: {path}",
  "template.edit.readFailed": "Failed to read the draft",
  "template.edit.invalid": "❌ Draft failed validation and was kept: {path}",
  "template.edit.notSaved": "⚠️  Editor exited without saving; the template is unchanged, draft kept: {path}",
  "template.edit.installed": "✅ Installed template: {name}",
  "template.render.invalid": "Template failed validation: {name} ({count} issues)",
  "template.render.failed": "Template rendering failed: {name}",

  "period.error.invalidDate": "Invalid date: {value} (expected YYYY-MM-DD)",
  "period.error.dateNotExist": "Invalid date: {value} (no such date)",
  "period.error.emptyDate": "(empty)",
  "period.error.endBeforeStart": "End date is earlier than start date: {range}",
  "period.error.invalidRange": "Invalid date range: {raw} (example: 2026-12-01..2026-12-07)",
  "period.error.mutuallyExclusive": "The period argument cannot be combined with --since/--until",
  "period.title.day": "{date} Daily Report",
  "period.title.week": "{range} Weekly Report",
  "period.title.month": "{range} Monthly Report",
  "period.title.range": "{range} Work Report",

  "classify.noise.empty": "Empty commit",
  "classify.noise.redundantMerge": "Redundant merge",
  "classify.noise.duplicate": "Duplicate commit",
  "classify.noise.snapshot": "Auto snapshot",
  "classify.merge": "Merge",
  "classify.mergeConflict": "Merge with possible conflict resolution",
  "classify.foldedItem": "{label} {count}",
  "classify.foldedSeparator": ", ",

  "render.sectionDate": "[{date}]",

  "infra.git.error.unknown": "Unknown error",
  "infra.git.error.missing": "git executable not found",
  "infra.git.error.timeout": "git command timed out",
  "infra.git.error.failed": "git command failed",
  "infra.git.error.pathMissing": "Path does not exist: {path}",
  "infra.git.error.noUserName": "user.name is not configured",
  "infra.git.error.bufferOverflow": "git output exceeded the buffer limit",
  "infra.git.error.exitCode": "git {args} exited with code {code}",
  "infra.git.skippedCandidates": {
    one: "Candidate commit {count} exceeds the limit of {limit}",
    other: "Candidate commits {count} exceed the limit of {limit}",
  },

  "infra.store.skipped": {
    one: "⚠️  Skipped {count} unreadable record",
    other: "⚠️  Skipped {count} unreadable records",
  },
  "infra.store.error.backupFailed": "⚠️  Data file is corrupted and backup failed: {file} ({message})",
  "infra.store.error.schemaTooNew":
    "Data file version {version} is newer than supported {supported}; write refused (please upgrade work-report)",
  "infra.store.corruptBackedUp": "⚠️  Data file is corrupted; backed up to {backup}",
  "infra.store.migrated": "Migrated legacy data to {file} (original kept at {legacy})",
  "infra.store.legacyUnreadable": "⚠️  Legacy data file is unreadable and was skipped: {legacy} ({message})",
  "infra.store.legacyNotObject": "content is not a JSON object",
  "infra.store.identityDefaultDropped": "⚠️  Default identity no longer exists; reset to null: {id}",
  "infra.store.identityRestored":
    "⚠️  IDENTITY_RESTORED_FROM_MIRROR: restored identity fields from meta.bak.json: {fields}",
  "infra.store.backupIgnored": "meta.bak.json ignored: {file} ({message})",

  "diagnostics.IDENTITY_ALL_AUTHORS":
    "IDENTITY_ALL_AUTHORS: no identity configured, counting all authors: {path}",
  "diagnostics.IDENTITY_NAME_ONLY_MATCH":
    "IDENTITY_NAME_ONLY_MATCH: identity {name} has no email, matching by exact name only",
  "diagnostics.IDENTITY_REGEX_FALLBACK":
    "IDENTITY_REGEX_FALLBACK: author identifier cannot be escaped safely, --author prefilter skipped: {value}",
  "diagnostics.IDENTITY_RESTORED_FROM_MIRROR":
    "IDENTITY_RESTORED_FROM_MIRROR: restored identity fields from meta.bak.json: {fields}",
  "diagnostics.PROJECT_PATH_MISSING": "PROJECT_PATH_MISSING: path does not exist: {path}",
  "diagnostics.PROJECT_NOT_REPO": "PROJECT_NOT_REPO: not a Git repository: {path}",
  "diagnostics.PROJECT_SKIPPED": "PROJECT_SKIPPED: project unavailable: {path}",

  "template.diag.UNCLOSED_BLOCK": 'Block {{#{name}}} is not closed; expected {{/{name}}}',
  "template.diag.MISMATCHED_CLOSE":
    "Closing tag {{/{name}}} does not match the open tag {{/{openName}}} (open tag at line {openLine}, column {openColumn})",
  "template.diag.MISMATCHED_CLOSE_ORPHAN": "Closing tag {{/{name}}} has no matching open tag",
  "template.diag.UNEXPECTED_ELSE":
    "Unexpected {{else}}: not inside an if block, or the if already has an else",
  "template.diag.UNKNOWN_BLOCK": "Unknown block: {{#{name}}}",
  "template.diag.BAD_CLOSE": "Unrecognized closing tag: {text}",
  "template.diag.BAD_PATH": "Invalid path: {path}",
  "template.diag.UNKNOWN_PATH": "Unknown path: {path}",
  "template.diag.UNKNOWN_PATH_HINT": "Unknown path: {path} (did you mean {suggestion}?)",
  "template.diag.RESERVED_PATH": "Path uses a reserved key: {path}",
  "template.diag.OPEN_MAP": "Dynamic key map cannot be drilled into: {path}",
  "template.diag.TYPE_ERROR": "Path {path} cannot be used here (expected {expected})",
  "template.diag.I18N_KEY_MISSING": "i18n message key not found: {key}",
  "template.diag.I18N_ARG_TYPE": "i18n argument {name} must be a scalar path",
  "template.diag.TOO_DEEP": "Nesting exceeds {max} levels",
  "template.diag.BAD_METADATA": "Invalid template metadata version: {value}",
  "template.diag.BAD_TRIM": 'Invalid template metadata trim: {value} (only "lines" is supported)',
};
