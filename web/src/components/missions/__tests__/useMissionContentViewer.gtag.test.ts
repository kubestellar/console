/**
 * GA4 wiring tests for useMissionContentViewer.selectNode's directory arm.
 *
 * The #14177 state split moved the mission browser's directory selection
 * out of MissionBrowser.tsx and dropped the emitFixerBrowsed(node.path)
 * call that lived at the top of it, leaving ksc_fixer_browsed a dead event
 * (emitter exported, never called). These tests pin the restored wiring:
 * one event per directory node selected, carrying the tree path; and no
 * event for file nodes (file selection is ksc_fixer_viewed's job, emitted
 * from applySelectedFileContent, not the browse arm's).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import type { MissionExport } from "../../../lib/missions/types";

const { mockEmitFixerBrowsed, mockFetchDirectoryEntries, mockToast } =
  vi.hoisted(() => ({
    mockEmitFixerBrowsed: vi.fn(),
    mockFetchDirectoryEntries: vi.fn(),
    mockToast: vi.fn(),
  }));

vi.mock("../../../lib/analytics", () => ({
  emitFixerBrowsed: mockEmitFixerBrowsed,
  emitFixerViewed: vi.fn(),
  emitFixerImported: vi.fn(),
  emitFixerImportError: vi.fn(),
  emitFixerLinkCopied: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("../../ui/Toast", () => ({
  useToast: () => ({ showToast: mockToast }),
}));

vi.mock("../browser", () => ({
  fetchDirectoryEntries: mockFetchDirectoryEntries,
  fetchNodeFileContent: vi.fn(),
  fetchMissionContent: vi.fn(),
  getMissionShareUrl: vi.fn(),
}));

import { useMissionContentViewer } from "../MissionContentViewer.hooks";
import type { TreeNode } from "../browser";

const baseOptions = {
  isOpen: true,
  activeTab: "fixes" as const,
  setActiveTab: vi.fn(),
  onClose: vi.fn(),
  onImport: vi.fn(),
  installerMissions: [] as MissionExport[],
  fixerMissions: [] as MissionExport[],
  revealMissionInTree: vi.fn(),
};

function directoryNode(path: string): TreeNode {
  return {
    id: path,
    name: path.split("/").pop() ?? path,
    type: "directory",
    path,
  } as unknown as TreeNode;
}

function fileNode(path: string): TreeNode {
  return {
    id: path,
    name: path.split("/").pop() ?? path,
    type: "file",
    path,
  } as unknown as TreeNode;
}

describe("useMissionContentViewer directory-browse GA4 event", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchDirectoryEntries.mockResolvedValue([]);
  });

  it("fires ksc_fixer_browsed with the tree path when a directory node is selected", async () => {
    const { result } = renderHook(() => useMissionContentViewer(baseOptions));
    await act(async () => {
      await result.current.selectNode(directoryNode("fixes/networking"));
    });
    expect(mockEmitFixerBrowsed).toHaveBeenCalledTimes(1);
    expect(mockEmitFixerBrowsed).toHaveBeenCalledWith("fixes/networking");
    expect(mockFetchDirectoryEntries).toHaveBeenCalledTimes(1);
  });

  it("fires one event per directory selection, not one per cache listener ping", async () => {
    const { result } = renderHook(() => useMissionContentViewer(baseOptions));
    await act(async () => {
      await result.current.selectNode(directoryNode("fixes/a"));
      await result.current.selectNode(directoryNode("fixes/b"));
    });
    expect(mockEmitFixerBrowsed).toHaveBeenCalledTimes(2);
    expect(mockEmitFixerBrowsed).toHaveBeenNthCalledWith(1, "fixes/a");
    expect(mockEmitFixerBrowsed).toHaveBeenNthCalledWith(2, "fixes/b");
  });

  it("still fires the browse event when the directory fetch fails (the user opened the directory)", async () => {
    mockFetchDirectoryEntries.mockRejectedValue(new Error("fetch failed"));
    const { result } = renderHook(() => useMissionContentViewer(baseOptions));
    await act(async () => {
      await result.current.selectNode(directoryNode("fixes/empty"));
    });
    expect(mockEmitFixerBrowsed).toHaveBeenCalledWith("fixes/empty");
    await waitFor(() => {
      expect(result.current.directoryEntries).toEqual([]);
    });
  });

  it("does not fire the browse event for a file node", async () => {
    const { result } = renderHook(() => useMissionContentViewer(baseOptions));
    await act(async () => {
      await result.current.selectNode(fileNode("fixes/networking/dns.json"));
    });
    expect(mockEmitFixerBrowsed).not.toHaveBeenCalled();
  });
});
