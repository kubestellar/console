#!/usr/bin/env python3
"""Regression tests for the Auto-QA feedback-gaps scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-feedback-gaps.test.py

Every finding run 48791370843 filed for this focus day (13 of them, #25717)
was a heuristic false positive on current main except one genuine gap
(Marketplace remove deleting an installed dashboard without confirmation,
fixed in the same change): test-file mocks, success UIs missing from the
word list, form fragments split from their handler hooks, deletes guarded
by a child component's ConfirmDialog, and localStorage cache clears. These
tests pin the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class FeedbackGapsScannerTests(unittest.TestCase):
    def scan_forms(self, tree):
        start = WORKFLOW.index('          # Find form submissions without feedback.')
        end = WORKFLOW.index('          if [ -n "$FORMS_NO_FEEDBACK" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$FORMS_NO_FEEDBACK"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def scan_deletes(self, tree):
        start = WORKFLOW.index('          # Find delete handlers without confirmation.')
        end = WORKFLOW.index('          if [ -n "$DELETE_NO_CONFIRM" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$DELETE_NO_CONFIRM"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    # ---------------- forms half ----------------

    def test_test_files_are_excluded_forms(self):
        out = self.scan_forms({
            'src/components/Foo.tsx': 'x\n',
            'src/components/Foo.test.tsx': '<form onSubmit={vi.fn()} />\n',
        })
        self.assertEqual('', out)

    def test_success_view_counts_as_feedback(self):
        # FeedbackModal renders FeedbackSuccessView on submit; the old word
        # list (toast|showSuccess|setSuccess|setMessage) missed it.
        out = self.scan_forms({
            'src/components/FeedbackModal.tsx': (
                'import { FeedbackSuccessView } from \'./FeedbackModal.parts\'\n'
                '<form ref={formRef} onSubmit={handleSubmit}>\n'
            ),
        })
        self.assertEqual('', out)

    def test_handler_hook_split_counts_as_feedback(self):
        # QuantumControlPanel's form submits through useQuantumControls,
        # which toasts; the panel itself is presentational.
        out = self.scan_forms({
            'src/components/QuantumControlPanel.tsx': (
                'import { useQuantumControls } from \'./hooks/useQuantumControls\'\n'
                '<form onSubmit={q.handleCustomQasmSubmit} />\n'
            ),
            'src/components/hooks/useQuantumControls.ts': (
                'showToast(t(\'quantumControlPanel.customQasmSaved\'), \'success\')\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_form_gap_is_still_reported(self):
        out = self.scan_forms({
            'src/components/GapForm.tsx': (
                '<form onSubmit={handleSubmit}>\n'
                '<input value={name} />\n'
                '</form>\n'
            ),
        })
        self.assertIn('GapForm.tsx', out)

    # ---------------- deletes half ----------------

    def test_test_files_are_excluded_deletes(self):
        out = self.scan_deletes({
            'src/components/Foo.tsx': 'x\n',
            'src/components/Foo.test.tsx': 'const handleDelete = vi.fn()\nhandleDelete(1)\n',
        })
        self.assertEqual('', out)

    def test_child_component_dialog_guards_the_prop(self):
        # TeamManagement hands onDeleteTeam={handleDelete} to TeamDetail,
        # whose own file renders the ConfirmDialog guarding the delete.
        out = self.scan_deletes({
            'src/pages/TeamManagement.tsx': (
                'const handleDelete = async () => {}\n'
                '<TeamDetail onDeleteTeam={handleDelete} />\n'
            ),
            'src/components/TeamDetail.tsx': (
                'import { ConfirmDialog } from \'../lib/modals\'\n'
                'interface TeamDetailProps { onDeleteTeam: () => void }\n'
            ),
        })
        self.assertEqual('', out)

    def test_prop_consumer_dialog_guards_the_chain(self):
        # onRemoveMember={handleRemoveMember} is forwarded to a component
        # declaring the same prop that renders the ConfirmDialog.
        out = self.scan_deletes({
            'src/pages/TeamManagement.tsx': (
                '<TeamDetail\n'
                '  onRemoveMember={handleRemoveMember} />\n'
            ),
            'src/components/TeamMemberManager.tsx': (
                'onRemoveMember: (userId: string) => Promise<boolean>\n'
                '<ConfirmDialog onConfirm={handleRemove} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_callback_prop_split_follows_the_definer(self):
        # onDelete={() => onDeleteResource(...)} in DrasiPipelineCanvas: the
        # definer (DrasiReactiveGraph's deleteResource) opens the ConfirmDialog.
        out = self.scan_deletes({
            'src/components/DrasiPipelineCanvas.tsx': (
                'onDelete={() => onDeleteResource(\'source\', source.id, source.name)}\n'
            ),
            'src/components/DrasiReactiveGraph.state.ts': (
                'const deleteResource = useCallback(() => {\n'
                '  setPendingConfirm({ onConfirm: async () => {} })\n'
                '})\n'
            ),
        })
        self.assertEqual('', out)

    def test_storage_cache_clear_is_not_a_user_delete(self):
        # localStorage.removeItem on cache keys (tour flags, auth cache) is
        # not a destructive user-data action.
        out = self.scan_deletes({
            'src/hooks/useTour.tsx': (
                'const resetTour = useCallback(() => {\n'
                '  safeStorage(() => localStorage.removeItem(STORAGE_KEY_TOUR_COMPLETED))\n'
                '}, [])\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_delete_gap_is_still_reported(self):
        out = self.scan_deletes({
            'src/components/Marketplace.tsx': (
                'const handleRemove = async (item) => {\n'
                '  await removeItem(item)\n'
                '}\n'
            ),
        })
        self.assertIn('Marketplace.tsx', out)


if __name__ == '__main__':
    unittest.main()
