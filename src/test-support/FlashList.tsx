import { createElement, Fragment, type ReactNode } from "react";

// Test stand-in for @shopify/flash-list (it refuses to load outside React Native's new
// architecture). Draws every row in order, which is all a unit test needs.
export type FlashListRef<T> = { scrollToOffset: (options: { offset: number }) => void; _t?: T };

export function FlashList<T>(props: {
  data: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (info: { item: T; index: number }) => ReactNode;
  ListHeaderComponent?: ReactNode;
  ListFooterComponent?: ReactNode;
}) {
  return createElement(
    "div",
    { "data-testid": "flash-list" },
    props.ListHeaderComponent,
    props.data.map((item, index) =>
      createElement(
        Fragment,
        { key: props.keyExtractor(item, index) },
        props.renderItem({ item, index }),
      ),
    ),
    props.ListFooterComponent,
  );
}
