/**
 * Unit tests for scripts/keyboard-a11y-scan.mjs
 *
 * The Auto-QA a11y focus day used to grep line-by-line for `onClick=` and
 * `<div.*onClick`, which mis-attributed multi-line JSX attributes and blamed
 * wrapping <div>s for nested <button onClick> (kubestellar/console#23748).
 * These tests pin the tag-aware behaviour so the heuristics cannot regress.
 *
 * Runner: node:test, run from the repo root with
 *   node --test scripts/__tests__/keyboard-a11y-scan.test.mjs
 * The root scripts/ tree is outside web/vite.config.ts's vitest include,
 * so vitest cannot collect it (see pre-merge-gate.yml "Repo scripts unit
 * tests"); node --test needs no web/ install, matching how auto-qa.yml
 * runs the other repo-script suites.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINDING_KIND, findTagEnd, formatFindings, scanSource } from '../keyboard-a11y-scan.mjs';

const kinds = findings => findings.map(f => f.kind);

// ── findTagEnd ───────────────────────────────────────────────────────────────

test('findTagEnd skips arrow functions inside braces so `=>` does not close the tag', () => {
  const src = '<div onClick={() => go()} className="x">body</div>';
  const end = findTagEnd(src, '<div'.length);
  assert.equal(src.slice(0, end), '<div onClick={() => go()} className="x">');
});

test('findTagEnd skips quoted attribute values containing >', () => {
  const src = '<div title="a > b" onClick={fn}>x</div>';
  const end = findTagEnd(src, '<div'.length);
  assert.equal(src.slice(0, end), '<div title="a > b" onClick={fn}>');
});

test('findTagEnd handles nested braces and template literals in handlers', () => {
  const src = '<div onClick={() => { const s = `>${a}`; run({ s }) }}>x</div>';
  const end = findTagEnd(src, '<div'.length);
  assert.equal(src.slice(end), 'x</div>');
});

test('findTagEnd returns -1 when the tag never closes', () => {
  assert.equal(findTagEnd('<div onClick={fn}', '<div'.length), -1);
});

// ── scanSource: false positives from #23748 ──────────────────────────────────

test('scanSource does not flag a native <button> whose onClick is on a later line', () => {
  const src = [
    '<button',
    "  onClick={() => onReset('add_missing')}",
    '  className="w-full"',
    '>',
    '  Add',
    '</button>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource does not flag a <Button> component with multi-line attributes', () => {
  const src = ['<Button', '  variant="ghost"', '  size="sm"', '  onClick={() => setCollapsed(false)}', '/>'].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource does not flag *Button / *Link components', () => {
  assert.deepEqual(scanSource('<IconButton onClick={fn} />'), []);
  assert.deepEqual(scanSource('<NavLink onClick={fn} to="/x" />'), []);
});

test('scanSource does not blame a wrapping <div> for a nested <button onClick> on the same line', () => {
  const src = '<div className="flex gap-2"><button type="button" onClick={() => go()}>Go</button></div>';
  assert.deepEqual(scanSource(src), []);
});

test('scanSource honours an onKeyDown that lives on a different line from onClick', () => {
  const src = ['<div', '  role="button"', '  tabIndex={0}', '  onClick={onClose}', '  onKeyDown={handleKey}', '>'].join(
    '\n',
  );
  assert.deepEqual(scanSource(src), []);
});

test('scanSource honours role/tabIndex/onKeyDown wired through a conditional spread object', () => {
  // The repo's established conditional idiom (CardListItem, StatBlock): the
  // keyboard wiring lives in object-property form inside a spread, which the
  // `=`-anchored patterns never matched (kubestellar/console#25614).
  const src = [
    '<div',
    '  onClick={handleClick}',
    '  {...(handleClick ? {',
    "    role: 'button' as const,",
    '    tabIndex: 0,',
    "    onKeyDown: (e) => { if (e.key === 'Enter') handleClick() } } : {})}",
    '>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource does not blame an outer tag for an onClick nested in an attribute value', () => {
  // CardControlsRow usage sites: the onClick belongs to the <button> inside
  // the extra={...} expression; the nested tag is scanned on its own.
  const src = [
    '<CardControlsRow',
    '  extra={(',
    '    <button onClick={() => setHideCompleted(!hideCompleted)}>',
    '      Hide done',
    '    </button>',
    '  )}',
    '/>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource skips aria-hidden="true" elements such as modal backdrops', () => {
  const src = '<div onClick={close} aria-hidden="true" className="fixed inset-0" />';
  assert.deepEqual(scanSource(src), []);
});

// ── scanSource: true positives ───────────────────────────────────────────────

test('scanSource flags a clickable <div> without role/tabIndex and without a key handler as both kinds', () => {
  const src = ['<div', '  onClick={() => onDrillDown(cluster)}', '  className="cursor-pointer"', '>'].join('\n');
  const findings = scanSource(src, 'X.tsx');
  assert.deepEqual(kinds(findings).sort(), [FINDING_KIND.CLICK_NO_KEY, FINDING_KIND.DIV_NO_ROLE].sort());
  assert.equal(findings[0].file, 'X.tsx');
  assert.equal(findings[0].line, 2);
  assert.equal(findings[0].tag, 'div');
  assert.equal(findings[0].snippet, 'onClick={() => onDrillDown(cluster)}');
});

test('scanSource flags a <div role="button" tabIndex={0}> that still lacks a key handler as click-no-key only', () => {
  const src = '<div role="button" tabIndex={0} onClick={fn}>x</div>';
  assert.deepEqual(kinds(scanSource(src)), [FINDING_KIND.CLICK_NO_KEY]);
});

test('scanSource flags a <div onClick onKeyDown> without role/tabIndex as div-no-role only', () => {
  const src = '<div onClick={fn} onKeyDown={fn}>x</div>';
  assert.deepEqual(kinds(scanSource(src)), [FINDING_KIND.DIV_NO_ROLE]);
});

test('scanSource flags a non-button custom component with onClick but no key handler', () => {
  const src = '<Card onClick={open} title="x" />';
  const findings = scanSource(src);
  assert.deepEqual(kinds(findings), [FINDING_KIND.CLICK_NO_KEY]);
  assert.equal(findings[0].tag, 'Card');
});

test('scanSource still flags a direct onClick when the same tag also nests one in an attribute value', () => {
  // The nested-expression suppression must not hide the outer tag's own
  // unwired onClick: first non-nested occurrence decides.
  const src = [
    '<div',
    '  onClick={activate}',
    '  extra={<button onClick={() => inner()}>inner</button>}',
    '>',
    '</div>',
  ].join('\n');
  const findings = scanSource(src);
  assert.deepEqual(kinds(findings).sort(), [FINDING_KIND.CLICK_NO_KEY, FINDING_KIND.DIV_NO_ROLE].sort());
  assert.equal(findings[0].tag, 'div');
});

test('scanSource still flags a spread object that wires only role without a key handler', () => {
  // Object-property form counts as wiring only when BOTH role/tabIndex and
  // a key handler are present; a role-only spread still leaves click-no-key.
  const src = [
    '<div',
    '  onClick={handleClick}',
    "  {...(cond ? { role: 'button', tabIndex: 0 } : {})}",
    '>',
  ].join('\n');
  assert.deepEqual(kinds(scanSource(src)), [FINDING_KIND.CLICK_NO_KEY]);
});

test('scanSource reports the line of the onClick attribute, not of the tag start', () => {
  const src = ['<span', '  className="x"', '', '  onClick={fn}', '/>'].join('\n');
  assert.equal(scanSource(src)[0].line, 4);
});

test('scanSource scans multiple tags in one file independently', () => {
  const src = [
    '<button onClick={a}>ok</button>',
    '<div onClick={b}>bad</div>',
    '<div role="button" tabIndex={0} onClick={c} onKeyDown={c}>fine</div>',
  ].join('\n');
  const findings = scanSource(src);
  assert.equal(findings.every(f => f.line === 2), true);
  assert.equal(findings.length, 2);
});

// ── formatFindings ───────────────────────────────────────────────────────────

test('formatFindings renders each kind under its own heading and truncates to max', () => {
  const findings = [
    { kind: FINDING_KIND.CLICK_NO_KEY, file: 'a.tsx', line: 1, tag: 'div', snippet: 'onClick={x}' },
    { kind: FINDING_KIND.CLICK_NO_KEY, file: 'b.tsx', line: 2, tag: 'div', snippet: 'onClick={y}' },
    { kind: FINDING_KIND.DIV_NO_ROLE, file: 'a.tsx', line: 1, tag: 'div', snippet: 'onClick={x}' },
  ];
  const out = formatFindings(findings, 1);
  assert.ok(out.includes('### Click handlers without keyboard equivalents'));
  assert.ok(out.includes('a.tsx:1: <div> onClick={x}'));
  assert.ok(out.includes('... and 1 more'));
  assert.ok(out.includes('### Clickable divs without role or tabIndex'));
  assert.ok(!out.includes('b.tsx:2'));
});

test('formatFindings returns an empty string when there are no findings', () => {
  assert.equal(formatFindings([]), '');
});

test('scanSource honours a keyboard-wiring helper spread', () => {
  // Helpers named *KeyboardProps return role/tabIndex/onKeyDown by contract
  // (the clickableRowKeyboardProps idiom from #25618); the spread wires the
  // tag the same way an inline onKeyDown would.
  const src = [
    '<div',
    '  onClick={() => drillToNamespace(cluster, ns)}',
    '  {...clickableRowKeyboardProps(() => drillToNamespace(cluster, ns))}',
    '>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource still flags an onClick when the helper spread is conditional and absent', () => {
  // The helper pattern only clears a tag that actually spreads the helper;
  // a conditional expression that does not match it still reports.
  const src = [
    '<div',
    '  onClick={activate}',
    '  {...(cond ? someOtherProps : {})}',
    '>',
  ].join('\n');
  const findings = scanSource(src);
  assert.deepEqual(kinds(findings).sort(), [FINDING_KIND.CLICK_NO_KEY, FINDING_KIND.DIV_NO_ROLE].sort());
});

// ── conditional *KeyboardProps helper forms (kubestellar/console#26069) ──────

test('scanSource honours a helper call inside a conditional ternary spread', () => {
  // The repo's conditional helper idiom (RecommendedTasksPanel,
  // SubmitTabAttachments, ViolationRow): the wiring lands only when the
  // element is interactive. The spread's own `{}` ternary branch sits
  // before the helper name, so the matcher must look past nested braces.
  const src = [
    '<div',
    '  onClick={() => !isScheduled && setExpandedId(rec.id)}',
    '  {...(isScheduled ? {} : clickableCardKeyboardProps(() => setExpandedId(rec.id)))}',
    '>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource honours a helper call inside an IIFE spread', () => {
  // ServiceDrillDown's endpoint rows: the targetRef guard decides whether
  // the row is interactive, and the helper call lives in the IIFE body.
  const src = [
    '<div',
    '  onClick={() => { if (addr.targetRef) onDrillToPod(cluster, ns, addr.targetRef) }}',
    '  {...(() => {',
    '    const targetRef = addr.targetRef',
    '    return targetRef ? clickableRowKeyboardProps(() => onDrillToPod(cluster, ns, targetRef)) : {}',
    '  })()}',
    '>',
  ].join('\n');
  assert.deepEqual(scanSource(src), []);
});

test('scanSource still flags a conditional spread that wires no helper', () => {
  // A ternary spread whose branches are both plain objects is not helper
  // wiring; the tag keeps both findings.
  const src = [
    '<div',
    '  onClick={activate}',
    '  {...(cond ? { className: "x" } : {})}',
    '>',
  ].join('\n');
  const findings = scanSource(src);
  assert.deepEqual(kinds(findings).sort(), [FINDING_KIND.CLICK_NO_KEY, FINDING_KIND.DIV_NO_ROLE].sort());
});
