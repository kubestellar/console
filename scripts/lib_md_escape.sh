#!/bin/bash
# scripts/lib_md_escape.sh
#
# Shared markdown-escaping helper for CI gate scripts that write
# $GITHUB_STEP_SUMMARY (console#25337). A filename under git can carry
# backticks, brackets, parens, angle brackets and pipes (any bytes except
# "/" and NUL), and the Actions Summary page renders those as live
# markdown: a suite or package entry named evil`[n](evil.example)<b>.test.sh
# breaks out of the code-span wrapper the renderers put around each entry
# and plants a live link plus raw HTML on the page a maintainer reads
# while triaging the failing check. The same class was fixed renderer by
# renderer on kubestellar/homebrew-tap (#836, #847/#848, #862) and
# kubestellar/console-kb (#2637); this helper is console's single owner of
# the rule so every renderer shares one strength.
#
# md_escape_field <string>
#   Print <string> as inert markdown content: `& < > ` [ ]` become HTML
#   entities (which render as the literal characters on GitHub, so the
#   reader still sees the original text) and `|` becomes \| so a table
#   cell cannot break the row layout. `\` becomes \\ first: GFM reads
#   backslash as an escape for the character that follows it, so a raw
#   backslash immediately before the pipe rule's output (`\` + `|`) would
#   render as a literal backslash followed by an UNescaped pipe and split
#   a table cell in two (layout corruption, not injection — brackets and
#   angles are entity-escaped either way). Doubling the backslash first
#   makes GFM consume one and render the other, so every table-cell
#   consumer of the helper keeps the row intact. sed is used rather than
#   bash ${var//pat/repl}: a literal & in a pattern replacement is special
#   under bash 5.2's patsub_replacement (it reuses the matched text), and
#   the entity replacements all contain & (the same note
#   kubestellar/homebrew-tap's lib_emit_summary.sh documents).
#
# This file is meant to be sourced, not executed directly:
#
#   source "$(dirname "${BASH_SOURCE[0]}")/lib_md_escape.sh"
#   printf '%s\n' "$(md_escape_field "$PR_CONTROLLED_VALUE")"
#
# Kept free of set -e and of any output besides the escaped string, so it
# is safe to source from scripts with different strictness settings and to
# call inside command substitutions.

md_escape_field() {
  printf '%s' "$1" | sed \
    -e 's/\\/\\\\/g' \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/`/\&#96;/g' \
    -e 's/\[/\&#91;/g' \
    -e 's/\]/\&#93;/g' \
    -e 's/|/\\|/g'
}
