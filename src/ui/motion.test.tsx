// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Text } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PopOnChange, splitNumber, useCountUp } from "./animated";
import { BottomSheet } from "./BottomSheet";
import {
  LoadingBlock,
  MetricCard,
  ScrollScreen,
  UnsavedChangesBar,
  useUnsavedChangesBar,
} from "./components";
import { ZeeLoader } from "./ZeeLoader";
import { PressableScale } from "./PressableScale";

afterEach(cleanup);

describe("splitNumber", () => {
  it("finds the figure inside a formatted money string", () => {
    expect(splitNumber("EGP 12,345.50")).toEqual({
      prefix: "EGP ",
      value: 12345.5,
      suffix: "",
      decimals: 2,
      grouped: true,
    });
  });

  it("keeps a trailing suffix and plain integers", () => {
    expect(splitNumber("12 orders")).toEqual({
      prefix: "",
      value: 12,
      suffix: " orders",
      decimals: 0,
      grouped: false,
    });
  });

  it("returns null when there is no plain number to count", () => {
    expect(splitNumber("—")).toBeNull();
  });
});

describe("motion with Reduce Motion on (the test default)", () => {
  function Counter({ text }: { text: string }) {
    return <Text testID="count">{useCountUp(text)}</Text>;
  }

  it("shows the real figure at once instead of counting", () => {
    render(<Counter text="EGP 1,250.00" />);
    expect(screen.getByTestId("count").textContent).toBe("EGP 1,250.00");
  });

  it("a metric card shows its value and announces it", () => {
    render(<MetricCard label="Sales" value="EGP 980.00" icon="cash" />);
    expect(screen.getByText("EGP 980.00")).toBeTruthy();
    expect(screen.getByLabelText("EGP 980.00")).toBeTruthy();
  });

  it("PopOnChange renders its child and keeps it when the value changes", () => {
    const { rerender } = render(
      <PopOnChange value={1}>
        <Text>3 new</Text>
      </PopOnChange>,
    );
    rerender(
      <PopOnChange value={2}>
        <Text>4 new</Text>
      </PopOnChange>,
    );
    expect(screen.getByText("4 new")).toBeTruthy();
  });
});

describe("PressableScale", () => {
  it("presses like a Pressable and resolves a style function", () => {
    const onPress = vi.fn();
    render(
      <PressableScale testID="tap" onPress={onPress} style={() => ({ padding: 4 })}>
        <Text>Tap</Text>
      </PressableScale>,
    );
    fireEvent.click(screen.getByTestId("tap"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("BottomSheet", () => {
  function renderSheet(onClose = vi.fn()) {
    render(
      <BottomSheet
        visible
        onClose={onClose}
        overlayStyle={{ flex: 1 }}
        sheetStyle={{ padding: 8 }}
        overlayLabel="Close"
        testID="sheet"
      >
        <Text>Sheet body</Text>
      </BottomSheet>,
    );
    return onClose;
  }

  it("shows its content and asks to close from the backdrop", () => {
    const onClose = renderSheet();
    expect(screen.getByText("Sheet body")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("tapping inside the sheet does not close it", () => {
    const onClose = renderSheet();
    fireEvent.click(screen.getByTestId("sheet"));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("UnsavedChangesBar", () => {
  it("says the changes are unsaved and saves from the bar", () => {
    const onSave = vi.fn();
    render(
      <UnsavedChangesBar
        testID="bar"
        message="You have unsaved changes."
        saveLabel="Save"
        onSave={onSave}
      />,
    );
    expect(screen.getByText("You have unsaved changes.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("bar-save"));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("does not save twice while a save is running", () => {
    const onSave = vi.fn();
    render(
      <UnsavedChangesBar
        testID="bar"
        message="Unsaved"
        saveLabel="Saving…"
        onSave={onSave}
        saving
      />,
    );
    fireEvent.click(screen.getByTestId("bar-save"));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("useUnsavedChangesBar", () => {
  function DraftForm({ onSave }: { onSave: () => void }) {
    const [dirty, setDirty] = useState(false);
    useUnsavedChangesBar({ dirty, message: "Unsaved edits", saveLabel: "Save now", onSave });
    return (
      <PressableScale testID="edit" onPress={() => setDirty(true)}>
        <Text>Edit</Text>
      </PressableScale>
    );
  }

  it("raises the screen's bar while a nested form is dirty and saves through it", () => {
    const onSave = vi.fn();
    render(
      <ScrollScreen>
        <DraftForm onSave={onSave} />
      </ScrollScreen>,
    );
    expect(screen.queryByTestId("unsaved-bar")).toBeNull();
    fireEvent.click(screen.getByTestId("edit"));
    expect(screen.getByText("Unsaved edits")).toBeTruthy();
    fireEvent.click(screen.getByTestId("unsaved-bar-save"));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe("ZeeLoader", () => {
  it("draws the mark alone when small and adds the lettering when large", () => {
    const { container, rerender } = render(<ZeeLoader size={24} testID="logo" />);
    expect(screen.getByTestId("logo")).toBeTruthy();
    expect(container.querySelectorAll("path")).toHaveLength(2);
    expect(container.querySelector("ellipse")).toBeNull();
    rerender(<ZeeLoader size={92} testID="logo" />);
    expect(container.querySelectorAll("path")).toHaveLength(3);
    expect(container.querySelector("ellipse")).not.toBeNull();
  });

  it("is the whole-screen loader, captioned with its label", () => {
    render(<LoadingBlock variant="page" label="Starting up" />);
    expect(screen.getByText("Starting up")).toBeTruthy();
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });
});
