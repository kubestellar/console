#!/usr/bin/env python3
"""Regression tests for the Auto-QA modal-safety scanner (no YAML dependency).

Run: python3 scripts/__tests__/auto-qa-modal-safety.test.py

Every finding run 48791370843 filed for this focus day (15 of them, #25718)
was a heuristic false positive on current main: test-file mocks, import names
and extracted-fragment comments matching the bare "Modal" substring, safe
form fragments inside closeOnBackdrop={false} parent modals, and a dev test
route with a <select>. These tests pin the corrected behaviour.
"""
from pathlib import Path
import os
import subprocess
import tempfile
import textwrap
import unittest

WORKFLOW = (Path(__file__).resolve().parents[2] / '.github/workflows/auto-qa.yml').read_text()


class ModalSafetyScannerTests(unittest.TestCase):
    def scan_backdrop(self, tree):
        start = WORKFLOW.index('          # Find modals with forms that allow backdrop close.')
        end = WORKFLOW.index('          if [ -n "$UNSAFE_MODALS" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$UNSAFE_MODALS"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def scan_escape(self, tree):
        start = WORKFLOW.index('          # Find modals without escape key handling.')
        end = WORKFLOW.index('          if [ -n "$MODAL_NO_ESCAPE" ]', start)
        script = textwrap.dedent(WORKFLOW[start:end])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for rel, content in tree.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content)
            result = subprocess.run(
                ['bash', '-eo', 'pipefail', '-c', script + '\nprintf "%s" "$MODAL_NO_ESCAPE"'],
                cwd=root, env={**os.environ, 'LC_ALL': 'C'}, capture_output=True, text=True,
                check=True,
            )
        return result.stdout.strip()

    def test_test_files_are_excluded_backdrop(self):
        out = self.scan_backdrop({
            'src/components/Foo.tsx': 'x\n',
            'src/components/Foo.test.tsx': 'vi.mock("../BaseModal")\n<select />\n',
        })
        self.assertEqual('', out)

    def test_import_name_is_not_a_modal_render(self):
        # ResourceRequestFields "Extracted from ReservationFormModal.tsx" and
        # `from './addCardModal.utils'`: the bare Modal substring in an import
        # or comment must not count as this file rendering a modal.
        out = self.scan_backdrop({
            'src/components/ResourceRequestFields.tsx': (
                'import { GPU_KEYS } from \'./ReservationFormModal.utils\'\n'
                '<input type="number" value={gpuCount} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_form_fragment_inside_safe_parent_modal(self):
        # ScheduleSelector renders form fields but lives inside
        # ReservationFormModal's closeOnBackdrop={false}; the fragment itself
        # renders no modal, so it must not be flagged.
        out = self.scan_backdrop({
            'src/components/ScheduleSelector.tsx': (
                '<input type="date" value={startDate} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_backdrop_click_guard_counts_as_prevention(self):
        # FeedbackModal blocks backdrop close with its own
        # handleBackdropClick stopPropagation guard, not the
        # closeOnBackdrop prop.
        out = self.scan_backdrop({
            'src/components/FeedbackModal.tsx': (
                'import { createPortal } from \'react-dom\'\n'
                'const handleBackdropClick = (e) => e.stopPropagation()\n'
                '<form onSubmit={handleSubmit} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_dev_test_route_is_not_a_modal(self):
        # pages/UnifiedDashboardTest.tsx is mounted by AppRoutes as a dev
        # ROUTES.TEST_* page; its <select> is a page control, not a modal form.
        out = self.scan_backdrop({
            'src/pages/UnifiedDashboardTest.tsx': (
                '<select value={selectedCard}>\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_backdrop_gap_is_still_reported(self):
        # The true-positive shape is a hand-rolled backdrop dialog (fixed
        # inset-0 + z-modal) rendering form fields with no close guard.
        out = self.scan_backdrop({
            'src/components/GapModal.tsx': (
                '<div className="fixed inset-0 z-modal flex items-center justify-center bg-black/60">\n'
                '<form onSubmit={handleSubmit}>\n'
                '<input value={name} />\n'
                '</form>\n'
                '</div>\n'
            ),
        })
        self.assertIn('GapModal.tsx', out)

    def test_confirm_dialog_only_file_is_safe_backdrop(self):
        # Run 50369783977 (#26095): TokenUsageSection, GitHubTokenSection,
        # ImportTab, ClusterGroups, ClusterGroupsSection,
        # QuantumControlsSection and MissionBrowserSidebar all render form
        # fields next to a <ConfirmDialog> and nothing else. ConfirmDialog
        # is built on closeOnBackdrop={false} (ConfirmDialog.tsx:83), so
        # the form fields cannot be lost to a backdrop click.
        out = self.scan_backdrop({
            'src/components/TokenUsageSection.tsx': (
                'import { ConfirmDialog } from \'../../../lib/modals/ConfirmDialog\'\n'
                '<input type="number" value={limit} />\n'
                '<ConfirmDialog isOpen={show} onClose={close} onConfirm={confirm} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_shared_sub_modal_annotation_honored_backdrop(self):
        # AiGenerationPanel / InlineAIAssist render inline panels whose only
        # sub-modal (ApiKeyPromptModal) guards itself; the header comment
        # documents the verified delegation.
        out = self.scan_backdrop({
            'src/components/dashboard/AiGenerationPanel.tsx': (
                '// Modal safety: AiGenerationPanel is an inline panel; the only sub-modal\n'
                '// used (ApiKeyPromptModal) already blocks backdrop clicks. See shared.tsx.\n'
                'import { ApiKeyPromptModal } from \'../cards/console-missions/shared\'\n'
                '<input value={prompt} />\n'
                '<ApiKeyPromptModal isOpen={showKeyPrompt} onDismiss={dismiss} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_corner_toast_portal_is_not_a_modal_backdrop(self):
        # NPSSurvey: createPortal renders a fixed bottom-right corner
        # widget with no backdrop and no inset-0 overlay; a portal alone
        # must not count as a modal surface.
        out = self.scan_backdrop({
            'src/components/feedback/NPSSurvey.tsx': (
                'import { createPortal } from \'react-dom\'\n'
                '<input type="checkbox" checked={allow} />\n'
                '<div className="fixed bottom-4 right-4 z-sticky w-80 rounded-xl">\n'
                '</div>\n'
            ),
        })
        self.assertEqual('', out)

    def test_basemodal_render_carries_escape_by_construction(self):
        # Run 50369783977 (#26095): AgentApprovalDialog, AgentSetupDialog
        # and APIKeySettings render <BaseModal ...> with no Escape word in
        # the file - BaseModal wires useModalNavigation internally
        # (BaseModal.tsx:90), so the render itself carries Escape.
        out = self.scan_escape({
            'src/components/agent/AgentApprovalDialog.tsx': (
                'import { BaseModal } from \'../../lib/modals/BaseModal\'\n'
                'const [isOpen, setIsOpen] = useState(false)\n'
                '<BaseModal isOpen={isOpen} onClose={onCancel} size="md">\n'
                '</BaseModal>\n'
            ),
        })
        self.assertEqual('', out)

    def test_modal_component_wrapper_delegates_escape(self):
        # ACMM renders <ACMMIntroModal>, SavedKeysTable /
        # UserManagementModal / ClusterGroups render <ConfirmDialog>,
        # FalcoAlertsCard renders <ApiKeyPromptModal>: the Escape handling
        # lives in the rendered component's own implementation file, which
        # this same scan visits separately. The wrapper must not be
        # flagged for the child's job.
        out = self.scan_escape({
            'src/components/acmm/ACMM.tsx': (
                'const [introOpen, setIntroOpen] = useState(false)\n'
                '<ACMMIntroModal isOpen={introOpen} onClose={closeIntro} />\n'
            ),
        })
        self.assertEqual('', out)

    def test_modal_safety_annotation_honored_escape(self):
        # AddClusterDialog / MissionControlDialog delegate Escape to a
        # sibling hook (useAddClusterForm.ts:68, useMissionControlDialog.ts:169);
        # the header comment documents where the handler lives.
        out = self.scan_escape({
            'src/components/clusters/AddClusterDialog.tsx': (
                '// Modal safety: Escape handling lives in the sibling hook\n'
                '// useAddClusterForm (keydown listener at useAddClusterForm.ts:68).\n'
                '<div className="fixed inset-0 z-modal" role="dialog" aria-modal="true">\n'
                '</div>\n'
            ),
        })
        self.assertEqual('', out)

    def test_real_escape_gap_is_still_reported(self):
        # The true-positive shape is a hand-rolled dialog (role="dialog" +
        # fixed inset-0) with no Escape/onKeyDown word and no annotation.
        out = self.scan_escape({
            'src/components/EscapeGap.tsx': (
                'const [isOpen, setIsOpen] = useState(false)\n'
                'return (\n'
                '  <div className="fixed inset-0 z-modal" role="dialog" aria-modal="true">\n'
                '  </div>\n'
                ')\n'
            ),
        })
        self.assertIn('EscapeGap.tsx', out)

    def test_test_files_are_excluded_escape(self):
        # All five escape findings were .test.tsx files mocking the modal away.
        out = self.scan_escape({
            'src/lib/NPSSurvey.tsx': 'x\n',
            'src/components/feedback/__tests__/NPSSurvey.test.tsx': (
                'import { createPortal } from \'react-dom\'\n'
                'vi.mock(\'react-dom\', () => ({ createPortal: (n) => n }))\n'
                'const mockIsVisible = { value: true }\n'
            ),
        })
        self.assertEqual('', out)


if __name__ == '__main__':
    unittest.main()
