// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RowMenu } from "./RowMenu";

// An item's actions behind one pencil button: the sheet lists them, and destructive ones ask first.
afterEach(cleanup);

describe("RowMenu", () => {
  it("opens a sheet of actions, runs the picked one", () => {
    const edit = vi.fn();
    render(
      <RowMenu
        testID="menu"
        items={[{ key: "edit", label: "Edit", testID: "edit", onPress: edit }, false, null]}
      />,
    );
    expect(screen.queryByTestId("edit")).toBeNull();
    fireEvent.click(screen.getByTestId("menu"));
    fireEvent.click(screen.getByTestId("edit"));
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it("asks before a destructive action and does nothing on cancel", () => {
    const remove = vi.fn();
    const items = [
      {
        key: "delete",
        label: "Delete",
        danger: true,
        testID: "delete",
        confirm: { title: "Delete this?", message: "Gone for good.", confirmLabel: "Delete" },
        onPress: remove,
      },
    ];
    render(<RowMenu testID="menu" items={items} />);
    fireEvent.click(screen.getByTestId("menu"));
    fireEvent.click(screen.getByTestId("delete"));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("delete-dialog-cancel"));
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("menu"));
    fireEvent.click(screen.getByTestId("delete"));
    fireEvent.click(screen.getByTestId("delete-dialog-confirm"));
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when every action is hidden", () => {
    render(<RowMenu testID="menu" items={[false, null]} />);
    expect(screen.queryByTestId("menu")).toBeNull();
  });
});
