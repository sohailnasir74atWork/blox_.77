#!/usr/bin/env bash
#
# Apply supabase/065_mod_feedback.sql (fair mod feedback: thanks, approved
# thank-you notes, private star feedback) to the LINKED Supabase project
# (Blox: jaimyhmanefvrijvjzxl) in one transaction, then check it. Only adds
# tables and functions, so app builds without the feature don't notice.
# Tested first: node scripts/mod-feedback/test065.mjs
#
# Run from the Blox app folder that is linked (supabase/.temp/project-ref):
#   ./scripts/mod-feedback/apply065.sh           # apply, then check
#   ./scripts/mod-feedback/apply065.sh --check   # read-only check
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SQL_FILE="$ROOT/supabase/065_mod_feedback.sql"
CLI=(npx --yes supabase@2.120.0)
[ -s "$SQL_FILE" ] || { echo "✖ $SQL_FILE not found." >&2; exit 1; }
[ -s "$ROOT/supabase/.temp/project-ref" ] || { echo "✖ project not linked (supabase/.temp/project-ref)." >&2; exit 1; }
[ "$(cat "$ROOT/supabase/.temp/project-ref")" = "jaimyhmanefvrijvjzxl" ] || { echo "✖ linked project is not Blox (jaimyhmanefvrijvjzxl)." >&2; exit 1; }
cd "$ROOT"

if [ "${1:-}" != "--check" ]; then
  TMP="$(mktemp -t apply065).sql"
  { echo 'begin;'; cat "$SQL_FILE"; echo 'commit;'; } > "$TMP"
  "${CLI[@]}" db query --linked -f "$TMP"
  rm -f "$TMP"
  echo "✔ applied"
fi

CHECK="$(mktemp -t check065).sql"
cat > "$CHECK" <<'SQL'
select
  (select count(*) from pg_proc where proname like 'mod_feedback_%') as functions,          -- 8
  (select count(*) from pg_tables where tablename like 'mod_feedback%') as tables,         -- 4
  (select count(*) from pg_trigger where tgname = 'mod_feedback_restat') as triggers,      -- 1
  (select count(*) from cron.job where jobname = 'mod-feedback-retention') as cron_jobs,   -- 1
  (select count(*) from pg_proc where proname like 'mod_feedback_%'
      and has_function_privilege('anon', oid, 'execute')) as anon_functions,               -- 2 (summary, list)
  has_table_privilege('authenticated', 'public.mod_feedback', 'select') as table_open,    -- false
  (select count(*) from public.mod_feedback) as feedback,
  (select count(*) from public.mod_feedback_thanks) as thanks;
SQL
"${CLI[@]}" db query --linked -f "$CHECK"
rm -f "$CHECK"
