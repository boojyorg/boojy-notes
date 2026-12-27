/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FolderStyleList } from "../../src/utils/folderStyles";

const api = {
  readFolderStyles: vi.fn<() => Promise<FolderStyleList>>(),
  styleFolder: vi.fn<() => Promise<FolderStyleList>>(),
  onFolderStylesChanged: vi.fn((_read: () => void) => () => {}),
};
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => api }));
const { useFolderStyles } = await import("../../src/hooks/useFolderStyles");

const onError = vi.fn();
const mount = () =>
  renderHook(({ vault }) => useFolderStyles(vault, onError), { initialProps: { vault: "/a" } });

beforeEach(() => {
  vi.clearAllMocks();
  api.readFolderStyles.mockResolvedValue([["Work", { icon: "star" }]]);
});
afterEach(cleanup);

it("shows a choice at once, then what the file holds", async () => {
  const { result } = mount();
  await waitFor(() => expect(result.current.folderStyles.size).toBe(1));
  let answer = (_: FolderStyleList) => {};
  api.styleFolder.mockReturnValue(new Promise((r) => (answer = r)));
  act(() => result.current.styleFolder("Work", { colour: "blue" }));
  expect(result.current.folderStyles.get("Work")).toEqual({ icon: "star", colour: "blue" });
  await act(async () => answer([["Work", { icon: "car", colour: "blue" }]]));
  expect(result.current.folderStyles.get("Work")).toEqual({ icon: "car", colour: "blue" });
});

it("takes back a choice that could not be kept, and says so", async () => {
  const { result } = mount();
  await waitFor(() => expect(result.current.folderStyles.size).toBe(1));
  api.styleFolder.mockRejectedValue(new Error("read-only"));
  act(() => result.current.styleFolder("Work", { icon: "gift" }));
  await waitFor(() => expect(onError).toHaveBeenCalled());
  await waitFor(() => expect(result.current.folderStyles.get("Work")).toEqual({ icon: "star" }));
});

it("reads again when told and when the window is come back to, and shows no other location's", async () => {
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.folderStyles.size).toBe(1));
  api.readFolderStyles.mockResolvedValue([["Home", { colour: "red" }]]);
  await act(async () => api.onFolderStylesChanged.mock.calls[0][0]());
  expect([...result.current.folderStyles.keys()]).toEqual(["Home"]);
  api.readFolderStyles.mockResolvedValue([]);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(result.current.folderStyles.size).toBe(0);
  api.readFolderStyles.mockReturnValue(new Promise(() => {}));
  rerender({ vault: "/b" });
  expect(result.current.folderStyles.size).toBe(0);
});
