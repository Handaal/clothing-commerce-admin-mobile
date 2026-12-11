import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { directionalIcon, endAlign, startAlign, useI18n } from "../i18n";
import { ZeeLoader } from "./ZeeLoader";
import { BarcodeScannerModal, scanningAvailable } from "./BarcodeScanner";
import { FitText } from "./FitText";
import { BottomSheet } from "./BottomSheet";
import {
  AnimatedListItem,
  ListCellMotion,
  PopOnChange,
  useCountUp,
  useRowMotion,
} from "./animated";
import { haptic } from "./haptics";
import { enter, riseFromBottom, sinkToBottom, spring } from "./motion";
import { PressableScale } from "./PressableScale";
import { channelLabel, statusLabel, statusTone } from "./status";
import { AppIcon, type AppIconName } from "./Icon";
import { layout, radius, shadows, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";

/**
 * react-native-web renders `dataSet` to real `data-*` attributes. The global web stylesheet
 * (app/+html.tsx) gives `[data-lift]` a gentle translate-up on hover and `[data-anim]` a smooth
 * transition. React Native's types don't model `dataSet`, so we attach it through a loosely-typed
 * prop bag; it is simply ignored on native.
 */
export const webLift = { dataSet: { lift: "true" } } as unknown as ViewProps;
const webAnim = { dataSet: { anim: "true" } } as unknown as ViewProps;

/**
 * A content-entrance hint for web: `[data-rise]` fades + rises the node in. Pass a 1-based `index`
 * (1–3) to stagger siblings. Ignored on native.
 */
export function webRise(index?: number): ViewProps {
  const key = index && index >= 1 && index <= 3 ? `rise-${index}` : "rise";
  return { dataSet: { [key]: "true" } } as unknown as ViewProps;
}

/**
 * Combined hover-lift + entrance-rise for a single node — a merged `dataSet` so neither effect is lost
 * (spreading {@link webLift} and {@link webRise} separately would clobber `dataSet`). Ignored on native.
 */
export function webLiftRise(index?: number): ViewProps {
  const key = index && index >= 1 && index <= 3 ? `rise-${index}` : "rise";
  return { dataSet: { lift: "true", [key]: "true" } } as unknown as ViewProps;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function readingDirection(isRTL: boolean) {
  return {
    textAlign: startAlign(isRTL),
    writingDirection: isRTL ? ("rtl" as const) : ("ltr" as const),
  };
}

function pageHeaderReadingDirection(isRTL: boolean) {
  return {
    // Native RTL swaps physical left/right alignment. Supplying `left` there produces the visual
    // reading-start edge in both LTR and RTL; web uses the explicit logical result.
    textAlign: Platform.OS === "web" ? startAlign(isRTL) : ("left" as const),
    writingDirection: isRTL ? ("rtl" as const) : ("ltr" as const),
  };
}

export function Screen({ children }: { children: ReactNode }) {
  const { styles } = useStyles();
  const { dir } = useI18n();
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.safeArea, { direction: dir }]}>
      <View style={styles.container}>
        <View style={styles.card}>{children}</View>
      </View>
    </SafeAreaView>
  );
}

interface UnsavedBarState {
  owner: object;
  message: string;
  saveLabel: string;
  saving: boolean;
  save: () => void;
}

const UnsavedBarContext = createContext<
  ((next: UnsavedBarState | null, owner: object) => void) | null
>(null);

/**
 * Lets a form anywhere inside a {@link ScrollScreen} raise the screen's floating "unsaved changes"
 * bar while it has edits, without owning the screen. Pass `dirty: false` (or unmount) to lower it.
 * Outside a ScrollScreen it does nothing. The bar always calls the form's latest `onSave`.
 */
export function useUnsavedChangesBar({
  dirty,
  saving = false,
  message,
  saveLabel,
  onSave,
}: {
  dirty: boolean;
  saving?: boolean;
  message: string;
  saveLabel: string;
  onSave: () => void;
}) {
  const register = useContext(UnsavedBarContext);
  const latest = useRef(onSave);
  useEffect(() => {
    latest.current = onSave;
  });
  const [owner] = useState(() => ({}));
  useEffect(() => {
    if (!register) return;
    register(
      dirty ? { owner, message, saveLabel, saving, save: () => latest.current() } : null,
      owner,
    );
  }, [register, owner, dirty, saving, message, saveLabel]);
  useEffect(() => {
    if (!register) return;
    return () => register(null, owner);
  }, [register, owner]);
}

/** A vertically scrolling variant of {@link Screen}, for list and detail surfaces. */
/** The long list a {@link ScrollScreen} draws after its content. Build it with {@link screenList}. */
export interface ScreenList {
  /** 0..count-1, kept stable between renders by {@link screenList}. */
  indexes: readonly number[];
  key: (index: number) => string;
  render: (index: number) => ReactNode;
  /** Shown under the last row (e.g. a "Load more" button). */
  footer?: ReactNode;
  /** Phones: called when the person scrolls near the last row (fetch the next page). */
  onEndReached?: () => void;
}

const indexCache = new Map<number, readonly number[]>();
function indexesUpTo(count: number): readonly number[] {
  let cached = indexCache.get(count);
  if (!cached) {
    cached = Array.from({ length: count }, (_, index) => index);
    if (indexCache.size > 50) indexCache.clear();
    indexCache.set(count, cached);
  }
  return cached;
}

/** Rows for a {@link ScrollScreen} `list`: one entry per item, keyed and drawn by the caller. */
export function screenList<T>(
  items: readonly T[],
  key: (item: T) => string,
  render: (item: T, index: number) => ReactNode,
  footer?: ReactNode,
  onEndReached?: () => void,
): ScreenList {
  return {
    indexes: indexesUpTo(items.length),
    key: (index) => key(items[index]!),
    render: (index) => render(items[index]!, index),
    footer,
    onEndReached,
  };
}

export function ScrollScreen({
  children,
  fixedHeader,
  wide = false,
  persistentAction,
  scrollToTopSignal,
  onRefresh,
  refreshing = false,
  list,
}: {
  children: ReactNode;
  /**
   * A long list shown after `children`. On phones it is drawn by a recycling list that only keeps
   * the rows on screen (thousands of orders stay smooth); the web build lays the rows out as usual.
   */
  list?: ScreenList;
  /** Stays visible above the scrolling content, inside the screen's safe area. */
  fixedHeader?: ReactNode;
  wide?: boolean;
  persistentAction?: ReactNode;
  scrollToTopSignal?: number;
  /** When provided, enables native pull-to-refresh and a web refresh affordance. */
  onRefresh?: () => void;
  /** Whether a refresh is currently in flight (spins the control). */
  refreshing?: boolean;
}) {
  const { styles, colors } = useStyles();
  const { dir, t } = useI18n();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const listRef = useRef<FlashListRef<number>>(null);
  const recycled = Boolean(list) && Platform.OS !== "web";
  // Pull-to-refresh on iPhone: the brand spinner fades in, grows and turns as the list is pulled, then
  // stays while refreshing. (Android keeps its own brand-coloured refresh circle, which reports no
  // pull distance to follow.)
  const brandPull = Boolean(onRefresh) && Platform.OS === "ios";
  const pull = useSharedValue(0);
  const busy = useSharedValue(refreshing ? 1 : 0);
  useEffect(() => {
    busy.set(withTiming(refreshing ? 1 : 0, { duration: 180 }));
  }, [refreshing, busy]);
  const pullMotion = useAnimatedStyle(() => {
    const reveal = Math.max(busy.get(), Math.min(1, pull.get() / 70));
    return {
      opacity: reveal,
      transform: [{ scale: 0.5 + 0.5 * reveal }, { rotate: `${pull.get() * 3}deg` }],
    };
  });
  // Forms inside this screen may raise the unsaved-changes bar (see useUnsavedChangesBar). Each form
  // keeps its own entry; the bar serves the most recently edited one, and stays while any is dirty.
  const [unsavedForms, setUnsavedForms] = useState<readonly UnsavedBarState[]>([]);
  const [registerUnsaved] = useState(
    () => (next: UnsavedBarState | null, owner: object) =>
      setUnsavedForms((current) => {
        const others = current.filter((entry) => entry.owner !== owner);
        return next ? [...others, next] : others;
      }),
  );
  const unsaved = unsavedForms[unsavedForms.length - 1];
  const floating =
    persistentAction ??
    (unsaved ? (
      <UnsavedChangesBar
        testID="unsaved-bar"
        message={unsaved.message}
        saveLabel={unsaved.saveLabel}
        saving={unsaved.saving}
        onSave={unsaved.save}
      />
    ) : null);
  useEffect(() => {
    if (scrollToTopSignal === undefined) return;
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [scrollToTopSignal]);
  const pullTracking = brandPull
    ? {
        scrollEventThrottle: 16,
        onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) =>
          pull.set(Math.max(0, -event.nativeEvent.contentOffset.y)),
      }
    : null;
  const refreshControl = onRefresh ? (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      // iPhone: the system spinner is hidden and the brand one below follows the finger.
      tintColor={brandPull ? "transparent" : colors.brand}
      colors={[colors.brand]}
      progressBackgroundColor={colors.surfaceRaised}
      title={brandPull ? undefined : t("common.pullToRefresh")}
      titleColor={colors.inkSubtle}
    />
  ) : undefined;
  const pageContent = (
    <UnsavedBarContext.Provider value={registerUnsaved}>{children}</UnsavedBarContext.Provider>
  );
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.safeArea, { direction: dir }]}>
      {fixedHeader}
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        // iOS lifts with padding; Android resizes with the inset. Web renders it as a plain view.
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {recycled && list ? (
          <FlashList
            ref={listRef}
            data={list.indexes}
            keyExtractor={(index) => list.key(index)}
            renderItem={({ item: index }) => (
              <ListCellMotion index={index} style={[styles.listCell, wide && styles.pageWide]}>
                {list.render(index)}
              </ListCellMotion>
            )}
            ListHeaderComponent={
              <View style={[styles.page, wide && styles.pageWide, styles.listHeader]}>
                {pageContent}
              </View>
            }
            ListFooterComponent={
              <View style={[styles.listFooter, floating ? styles.listFooterWithAction : null]}>
                {list.footer}
              </View>
            }
            {...pullTracking}
            onEndReached={list.onEndReached}
            onEndReachedThreshold={0.6}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
          />
        ) : (
          <ScrollView
            ref={scrollRef}
            {...pullTracking}
            contentContainerStyle={[
              styles.scrollContent,
              floating ? styles.scrollContentWithAction : null,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
          >
            <View style={[styles.page, wide && styles.pageWide]}>
              {pageContent}
              {list && list.indexes.length > 0 ? (
                <ResponsiveList>
                  {list.indexes.map((index) => (
                    <Fragment key={list.key(index)}>{list.render(index)}</Fragment>
                  ))}
                </ResponsiveList>
              ) : null}
              {list?.footer}
            </View>
          </ScrollView>
        )}
        {brandPull ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.pullIndicator, pullMotion]}
          >
            <ZeeLoader size={18} />
          </Animated.View>
        ) : null}
      </KeyboardAvoidingView>
      {floating ? (
        <View style={styles.persistentActionLayer} pointerEvents="box-none">
          <Animated.View
            entering={riseFromBottom()}
            exiting={sinkToBottom()}
            style={[styles.persistentActionContent, wide && styles.persistentActionContentWide]}
          >
            {floating}
          </Animated.View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export interface ActionDockItem {
  label: string;
  icon: AppIconName;
  onPress: () => void;
  testID?: string;
  emphasis?: "primary" | "secondary";
}

/** Contextual actions anchored above the persistent bottom navigation. */
export function ActionDock({ actions }: { actions: readonly ActionDockItem[] }) {
  const { styles, colors } = useStyles();
  if (actions.length === 0) return null;
  return (
    <View style={styles.actionDock}>
      {actions.map((action, index) => {
        const primary = (action.emphasis ?? (index === 0 ? "primary" : "secondary")) === "primary";
        return (
          <PressableScale
            key={`${action.label}-${index}`}
            testID={action.testID}
            accessibilityRole="button"
            onPress={action.onPress}
            {...webLift}
            style={({ pressed }) => [
              styles.actionDockButton,
              primary && styles.actionDockButtonPrimary,
              pressed && styles.buttonPressed,
            ]}
          >
            <AppIcon name={action.icon} size={18} color={primary ? colors.onBrand : colors.brand} />
            <Text
              numberOfLines={1}
              style={[styles.actionDockLabel, primary && styles.actionDockLabelPrimary]}
            >
              {action.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

export function PageHeader({
  title,
  eyebrow,
  icon,
  action,
  onBack,
}: {
  title: string;
  eyebrow?: string;
  icon?: AppIconName;
  action?: ReactNode;
  onBack?: () => void;
}) {
  const { styles, colors } = useStyles();
  const { t, isRTL, dir } = useI18n();
  return (
    <View testID="page-header" style={[styles.pageHeader, { direction: dir }]}>
      <View style={styles.pageHeaderRow}>
        <View style={styles.pageHeaderMain}>
          {onBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              onPress={onBack}
              {...webLift}
              style={({ pressed }) => [styles.pageHeaderBack, pressed && styles.buttonPressed]}
            >
              <AppIcon name={directionalIcon("arrow-left", isRTL)} size={20} color={colors.brand} />
            </Pressable>
          ) : null}
          <View style={styles.pageHeaderCopy}>
            {icon || eyebrow ? (
              <View style={styles.pageHeaderMeta}>
                {icon ? <AppIcon name={icon} size={16} color={colors.accent} /> : null}
                {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
              </View>
            ) : null}
            <Text
              testID="page-header-title"
              style={[styles.pageTitle, pageHeaderReadingDirection(isRTL)]}
            >
              {title}
            </Text>
          </View>
        </View>
        {action ? <View style={styles.pageHeaderAction}>{action}</View> : null}
      </View>
      <View style={styles.pageHeaderRule}>
        <View style={styles.pageHeaderRuleAccent} />
        <View style={styles.pageHeaderRuleLine} />
      </View>
    </View>
  );
}

export function Surface({
  children,
  testID,
  style,
  tone = "default",
}: {
  children: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  tone?: "default" | "muted" | "brand" | "accent";
}) {
  const { styles, surfaceToneStyles } = useStyles();
  return (
    <View testID={testID} style={[styles.surface, surfaceToneStyles[tone], style]}>
      {children}
    </View>
  );
}

export function FormSection({
  title,
  description,
  icon,
  children,
  testID,
}: {
  title: string;
  description?: string;
  icon?: AppIconName;
  children: ReactNode;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <Surface testID={testID} style={styles.formSection}>
      <View style={styles.formSectionHeader}>
        {icon ? (
          <View style={styles.formSectionIcon}>
            <AppIcon name={icon} size={21} color={colors.brand} />
          </View>
        ) : null}
        <View style={styles.formSectionCopy}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {description && infoOpen ? (
            <Text style={styles.sectionDescription}>{description}</Text>
          ) : null}
        </View>
        {description ? (
          <Pressable
            testID={testID ? `${testID}-info` : undefined}
            accessibilityRole="button"
            accessibilityLabel={t("common.moreInfo")}
            accessibilityState={{ expanded: infoOpen }}
            hitSlop={10}
            onPress={() => setInfoOpen((open) => !open)}
            style={({ pressed }) => [styles.infoButton, pressed && styles.buttonPressed]}
          >
            <AppIcon
              name={infoOpen ? "information" : "information-outline"}
              size={18}
              color={infoOpen ? colors.brand : colors.inkSubtle}
            />
          </Pressable>
        ) : null}
      </View>
      {children}
    </Surface>
  );
}

export function Notice({
  title,
  message,
  tone = "info",
  testID,
  action,
}: {
  title?: string;
  message: string;
  tone?: "info" | "success" | "warning" | "danger";
  testID?: string;
  action?: ReactNode;
}) {
  const { styles, noticeStyles, noticeIconBg, noticeInk } = useStyles();
  const icon: AppIconName =
    tone === "success"
      ? "check-circle-outline"
      : tone === "warning"
        ? "alert-outline"
        : tone === "danger"
          ? "alert-circle-outline"
          : "information-outline";
  return (
    <View testID={testID} style={[styles.notice, noticeStyles[tone]]}>
      <View style={[styles.noticeIcon, { backgroundColor: noticeIconBg[tone] }]}>
        <AppIcon name={icon} size={18} color={noticeInk[tone]} />
      </View>
      <View style={styles.noticeCopy}>
        {title ? (
          <Text style={[styles.noticeTitle, { color: noticeInk[tone] }]}>{title}</Text>
        ) : null}
        <Text style={[styles.noticeMessage, { color: noticeInk[tone] }]}>{message}</Text>
        {action ? <View style={styles.noticeAction}>{action}</View> : null}
      </View>
    </View>
  );
}

/**
 * A standardized failure notice for a mutation/operation error. The `heading`/`message` come from a
 * domain `describe*WriteError` helper; the action reflects the recovery affordance — a safe `Retry`
 * (reusing the idempotency key) when the outcome was ambiguous, otherwise a `Dismiss`. Pairs with a
 * transient toast but persists on screen so the manager can read and act on it.
 */
export function ErrorNotice({
  heading,
  message,
  onRetry,
  onDismiss,
  retryLabel,
  testID,
}: {
  heading?: string;
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  retryLabel?: string;
  testID?: string;
}) {
  const { t } = useI18n();
  return (
    <Notice
      tone="danger"
      title={heading}
      message={message}
      testID={testID}
      action={
        onRetry ? (
          <TextButton label={retryLabel ?? t("common.retry")} icon="refresh" onPress={onRetry} />
        ) : onDismiss ? (
          <TextButton label={t("common.dismiss")} icon="close" onPress={onDismiss} />
        ) : undefined
      }
    />
  );
}

export function SearchField({
  value,
  onChangeText,
  placeholder,
  testID,
  autoFocus,
  onScan,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  testID?: string;
  /** Open the keyboard as soon as the field appears (the dedicated search screen). */
  autoFocus?: boolean;
  /**
   * Offer a camera button that reads a barcode on a tag. The scanned code is put in the field
   * (through `onChangeText`) and then passed here, so a screen can jump straight to one exact match.
   * Phones only: the web build never shows the button.
   */
  onScan?: (code: string) => void;
}) {
  const { styles, colors } = useStyles();
  const { t, isRTL } = useI18n();
  const [scanning, setScanning] = useState(false);
  const resolvedPlaceholder = placeholder ?? t("common.search");
  const canScan = Boolean(onScan) && scanningAvailable();
  return (
    <>
      {canScan ? (
        <BarcodeScannerModal
          visible={scanning}
          onClose={() => setScanning(false)}
          onScanned={(code) => {
            onChangeText(code);
            onScan?.(code);
          }}
        />
      ) : null}
      (
      <View style={styles.searchField}>
        <AppIcon name="magnify" size={21} color={colors.inkSubtle} />
        <TextInput
          testID={testID}
          accessibilityLabel={resolvedPlaceholder}
          value={value}
          onChangeText={onChangeText}
          placeholder={resolvedPlaceholder}
          placeholderTextColor={colors.inkSubtle}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          style={[styles.searchInput, readingDirection(isRTL)]}
        />
        {value ? (
          <Pressable
            testID={testID ? `${testID}-clear` : undefined}
            accessibilityRole="button"
            accessibilityLabel={t("common.clearSearch")}
            hitSlop={8}
            onPress={() => onChangeText("")}
            style={({ pressed }) => [styles.clearSearch, pressed && styles.buttonPressed]}
          >
            <AppIcon name="close-circle" size={20} color={colors.inkSubtle} />
          </Pressable>
        ) : canScan ? (
          <Pressable
            testID={testID ? `${testID}-scan` : undefined}
            accessibilityRole="button"
            accessibilityLabel={t("scan.open")}
            hitSlop={8}
            onPress={() => setScanning(true)}
            style={({ pressed }) => [styles.clearSearch, pressed && styles.buttonPressed]}
          >
            <AppIcon name="barcode-scan" size={22} color={colors.ink} />
          </Pressable>
        ) : null}
      </View>
    </>
  );
}

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  icon?: AppIconName;
  /** Optional count shown as a badge inside the chip, making filters scannable at a glance. */
  count?: number;
}

export function FilterChips<T extends string>({
  options,
  selected,
  onSelect,
  testIDPrefix,
}: {
  options: readonly FilterOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
  testIDPrefix?: string;
}) {
  const { styles, colors } = useStyles();
  const { dir } = useI18n();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ direction: dir }}
      contentContainerStyle={styles.filterChips}
    >
      {options.map((option) => {
        const active = option.value === selected;
        return (
          <PressableScale
            key={option.value}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            aria-selected={active}
            onPress={() => onSelect(option.value)}
            style={({ pressed }) => [
              styles.filterChip,
              active && styles.filterChipActive,
              pressed && styles.buttonPressed,
            ]}
          >
            {option.icon ? (
              <AppIcon
                name={option.icon}
                size={16}
                color={active ? colors.onBrand : colors.inkMuted}
              />
            ) : null}
            <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
              {option.label}
            </Text>
            {option.count !== undefined ? (
              <View style={[styles.filterChipCount, active && styles.filterChipCountActive]}>
                <Text
                  testID={testIDPrefix ? `${testIDPrefix}-${option.value}-count` : undefined}
                  style={[styles.filterChipCountText, active && styles.filterChipCountTextActive]}
                >
                  {option.count}
                </Text>
              </View>
            ) : null}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

export function AccordionTrigger({
  title,
  description,
  icon,
  expanded,
  onPress,
  testID,
}: {
  title: string;
  description?: string;
  icon: AppIconName;
  expanded: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  return (
    <PressableScale
      scaleTo={0.985}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      aria-expanded={expanded}
      onPress={onPress}
      style={({ pressed }) => [
        styles.accordionTrigger,
        expanded && styles.accordionTriggerExpanded,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={[styles.accordionIcon, expanded && styles.accordionIconExpanded]}>
        <AppIcon name={icon} size={21} color={expanded ? colors.onBrand : colors.brand} />
      </View>
      <View style={styles.accordionCopy}>
        <Text style={styles.accordionTitle}>{title}</Text>
        {/* Collapsed rows show just the title; the description appears once the section opens. */}
        {description && expanded ? (
          <Text style={styles.accordionDescription}>{description}</Text>
        ) : null}
      </View>
      <AppIcon name={expanded ? "chevron-up" : "chevron-down"} size={22} color={colors.inkSubtle} />
    </PressableScale>
  );
}

export function MetricCard({
  label,
  value,
  icon,
  tone = "brand",
}: {
  label: string;
  value: string;
  icon: AppIconName;
  tone?: "brand" | "accent" | "neutral";
}) {
  const { colors, styles } = useStyles();
  const color =
    tone === "accent" ? colors.accent : tone === "neutral" ? colors.inkMuted : colors.brand;
  const iconBg =
    tone === "accent"
      ? colors.accentSoft
      : tone === "neutral"
        ? colors.surfaceMuted
        : colors.brandSoft;
  return (
    <View style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: iconBg }]}>
        <AppIcon name={icon} size={20} color={color} />
      </View>
      <CountUpFigure value={value} style={styles.metricValue} />
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

/** A card figure that counts up to its value when first shown (and when it changes). */
function CountUpFigure({ value, style }: { value: string; style: StyleProp<TextStyle> }) {
  const shown = useCountUp(value);
  return (
    <FitText style={style} accessibilityLabel={value}>
      {shown}
    </FitText>
  );
}

export interface SummaryMetric {
  label: string;
  value: string;
  icon: AppIconName;
  tone?: "brand" | "accent" | "neutral";
}

/** A compact, repeatable summary band for list screens. */
export function SummaryStrip({
  items,
  testID,
}: {
  items: readonly SummaryMetric[];
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  return (
    <View testID={testID} style={styles.summaryStrip}>
      {items.map((item) => {
        const color =
          item.tone === "accent"
            ? colors.accent
            : item.tone === "neutral"
              ? colors.inkMuted
              : colors.brand;
        const backgroundColor =
          item.tone === "accent"
            ? colors.accentSoft
            : item.tone === "neutral"
              ? colors.surfaceMuted
              : colors.brandSoft;
        return (
          <View key={item.label} style={styles.summaryMetric}>
            <View style={[styles.summaryMetricIcon, { backgroundColor }]}>
              <AppIcon name={item.icon} size={18} color={color} />
            </View>
            <View style={styles.summaryMetricCopy}>
              <CountUpFigure value={item.value} style={styles.summaryMetricValue} />
              <Text numberOfLines={1} style={styles.summaryMetricLabel}>
                {item.label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Phone-first list that promotes cards into two balanced columns on large phones/tablets. It keeps
 * the exact child test IDs and interactions; the wrapper changes presentation only.
 */
export function ResponsiveList({ children }: { children: ReactNode }) {
  const { styles } = useStyles();
  const { width } = useWindowDimensions();
  const columns = width >= 760 ? 2 : 1;
  const items = Children.toArray(children);
  return (
    <View style={styles.responsiveList}>
      {items.map((child, index) => (
        <AnimatedListItem
          key={isValidElement(child) && child.key !== null ? child.key : index}
          index={index}
          style={[styles.responsiveListItem, columns === 2 && styles.responsiveListItemWide]}
        >
          {child}
        </AnimatedListItem>
      ))}
    </View>
  );
}

/**
 * A quiet "read-only" indicator — a small lock chip used inline near a page title instead of a
 * full-width banner, so the status is conveyed without crowding the content.
 */
export function ReadOnlyChip({ label, testID }: { label?: string; testID?: string }) {
  const { styles, colors } = useStyles();
  const { t, dir } = useI18n();
  return (
    <View testID={testID} style={[styles.readOnlyChip, { direction: dir }]}>
      <AppIcon name="lock-outline" size={13} color={colors.inkSubtle} />
      <Text style={styles.readOnlyChipText}>{label ?? t("common.readOnly")}</Text>
    </View>
  );
}

/** A small, non-interactive status pill (e.g. a product/variant status). */
export function Badge({
  label,
  testID,
  tone = badgeTone(label),
}: {
  label: string;
  testID?: string;
  tone?: "neutral" | "brand" | "success" | "warning" | "danger" | "online" | "pos";
}) {
  const { styles, badgeStyles, badgeDotColor, badgeTextStyles } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    // A status that changes while you look at it (pending → delivered) pops once, so the change is seen.
    <PopOnChange value={`${tone}:${label}`} style={styles.badgeHolder}>
      <View style={[styles.badge, badgeStyles[tone], { direction: dir }]}>
        <View style={[styles.badgeDot, { backgroundColor: badgeDotColor[tone] }]} />
        <Text
          testID={testID}
          style={[styles.badgeText, badgeTextStyles[tone], readingDirection(isRTL)]}
        >
          {label}
        </Text>
      </View>
    </PopOnChange>
  );
}

/** A badge for a server lifecycle value: localized label + semantic tone (never the raw code). */
export function StatusBadge({ status, testID }: { status: string; testID?: string }) {
  const { t } = useI18n();
  return <Badge label={statusLabel(status, t)} tone={statusTone(status)} testID={testID} />;
}

function badgeTone(label: string): "neutral" | "brand" | "success" | "warning" | "danger" {
  const value = label.toLowerCase();
  if (["active", "completed", "published", "succeeded", "captured"].includes(value))
    return "success";
  if (["failed", "cancelled", "suspended", "archived", "inactive"].includes(value)) return "danger";
  if (["pending", "invited", "planned", "reserved", "authorized"].includes(value)) return "warning";
  // Channels/access labels are descriptive metadata, not health states; keep them neutral so semantic
  // success/warning/danger colors remain meaningful and visually scarce.
  if (["online", "pos", "read", "manage"].includes(value)) return "neutral";
  return "neutral";
}

/**
 * The order-channel flag: online in blue, POS in violet — distinct from the status colours so the
 * two channels are told apart at a glance. Any other channel falls back to a neutral badge.
 */
export function ChannelBadge({ channel, testID }: { channel: string; testID?: string }) {
  const { t } = useI18n();
  const value = channel.toLowerCase();
  const tone = value === "online" ? "online" : value === "pos" ? "pos" : "neutral";
  return <Badge label={channelLabel(channel, t)} tone={tone} testID={testID} />;
}

/** A pressable list row. Purely navigational — it never performs a mutation. */
export function PressableRow({
  onPress,
  testID,
  children,
  density = "default",
}: {
  onPress: () => void;
  testID?: string;
  children: ReactNode;
  density?: "default" | "compact";
}) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  const motion = useRowMotion();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      scaleTo={0.985}
      {...motion}
      {...webLift}
      style={({ pressed }) => [
        styles.row,
        { direction: dir },
        density === "compact" && styles.rowCompact,
        styles.rowInteractive,
        pressed && styles.rowPressed,
      ]}
    >
      <View style={[styles.rowContent, density === "compact" && styles.rowContentCompact]}>
        {children}
      </View>
      <AppIcon name={directionalIcon("chevron-right", isRTL)} size={22} color={colors.inkSubtle} />
    </PressableScale>
  );
}

/** A non-interactive card row (the visual sibling of {@link PressableRow}); children stack vertically. */
export function SurfaceRow({
  testID,
  children,
  density = "default",
}: {
  testID?: string;
  children: ReactNode;
  density?: "default" | "compact";
}) {
  const { styles } = useStyles();
  const { dir } = useI18n();
  const motion = useRowMotion();
  return (
    <Animated.View
      testID={testID}
      {...motion}
      style={[styles.row, { direction: dir }, density === "compact" && styles.rowCompact]}
    >
      {/* Stacked like PressableRow's content: a title and its facts read top-to-bottom and wrap
          inside the card, instead of lining up sideways and running off the screen. */}
      <View style={[styles.rowContent, density === "compact" && styles.rowContentCompact]}>
        {children}
      </View>
    </Animated.View>
  );
}

export function Eyebrow({ children, testID }: { children: ReactNode; testID?: string }) {
  const { styles } = useStyles();
  const { isRTL } = useI18n();
  return (
    <Text testID={testID} style={[styles.eyebrow, readingDirection(isRTL)]}>
      {children}
    </Text>
  );
}

export function Title({ children, testID }: { children: ReactNode; testID?: string }) {
  const { styles } = useStyles();
  const { isRTL } = useI18n();
  return (
    <Text testID={testID} style={[styles.title, readingDirection(isRTL)]}>
      {children}
    </Text>
  );
}

export function Body({ children, testID }: { children: ReactNode; testID?: string }) {
  const { styles } = useStyles();
  const { isRTL } = useI18n();
  return (
    <Text testID={testID} style={[styles.body, readingDirection(isRTL)]}>
      {children}
    </Text>
  );
}

/**
 * A loading state, always the animated Zee logo. `inline` (the default) is a small logo with a label,
 * for small sections; `page` is the large logo centred, for whole-screen waits (start-up, sign-in,
 * setup); `rows`, `detail` and `metrics` (named after the old placeholders) are the logo centred in
 * the page while its content loads. The label is the caption, so the wait is also said in words.
 */
export function LoadingBlock({
  label,
  variant = "inline",
}: {
  label: string;
  variant?: "inline" | "page" | "rows" | "detail" | "metrics";
}) {
  const { styles } = useStyles();
  const { isRTL, dir } = useI18n();
  if (variant !== "inline") {
    // Whole pages and in-page requests wait on the animated Zee logo (as the website does).
    return (
      <View
        style={[styles.loadingPage, variant !== "page" && styles.loadingSection]}
        accessibilityRole="progressbar"
        accessibilityLabel={label}
      >
        <ZeeLoader size={variant === "page" ? 92 : 72} delayed decorative />
        <Text style={[styles.loadingCaption, styles.loadingPageCaption]}>{label}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.loadingRow, { direction: dir }]}>
      <ZeeLoader size={24} />
      <Text style={[styles.body, readingDirection(isRTL)]}>{label}</Text>
    </View>
  );
}

/**
 * Loading placeholder that mirrors a list of rows — card silhouettes with an icon tile and two text
 * lines — so a loading list reads as "content arriving" rather than a lone spinner.
 */
export function SkeletonRows({ rows = 4, testID }: { rows?: number; testID?: string }) {
  const { styles } = useStyles();
  const { t } = useI18n();
  // Kept under its old name for the list screens: a list that is loading shows the animated logo.
  if (rows <= 1) {
    return (
      <View testID={testID} style={styles.loadingInlineLogo}>
        <ZeeLoader size={24} />
      </View>
    );
  }
  return (
    <View
      testID={testID}
      style={[styles.loadingPage, styles.loadingSection]}
      accessibilityRole="progressbar"
      accessibilityLabel={t("common.loading")}
    >
      <ZeeLoader size={72} delayed decorative />
    </View>
  );
}

/**
 * A floating bar for long forms: it rises from the bottom as soon as something is edited, says the
 * changes are not saved yet, and offers Save without scrolling back down. Pass it to
 * `ScrollScreen`'s `persistentAction` only while the form is dirty, so it leaves once saved.
 */
export function UnsavedChangesBar({
  message,
  saveLabel,
  onSave,
  saving = false,
  testID,
}: {
  message: string;
  saveLabel: string;
  onSave: () => void;
  saving?: boolean;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    <View testID={testID} style={[styles.unsavedBar, { direction: dir }]}>
      <AppIcon name="pencil-circle-outline" size={20} color={colors.warning} />
      <Text numberOfLines={2} style={[styles.unsavedBarText, readingDirection(isRTL)]}>
        {message}
      </Text>
      <PressableScale
        testID={testID ? `${testID}-save` : undefined}
        accessibilityRole="button"
        disabled={saving}
        onPress={onSave}
        style={({ pressed }) => [
          styles.unsavedBarButton,
          saving && styles.buttonDisabled,
          pressed && styles.buttonPressed,
        ]}
      >
        <Text style={styles.unsavedBarButtonText}>{saveLabel}</Text>
      </PressableScale>
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  testID,
  icon,
  variant = "primary",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  icon?: AppIconName;
  variant?: "primary" | "secondary";
}) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      {...(variant === "primary" && !disabled ? webLift : {})}
      style={({ pressed }) => [
        styles.button,
        { direction: dir },
        variant === "secondary" && styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      {icon ? (
        <AppIcon
          name={directionalIcon(icon, isRTL)}
          size={19}
          color={variant === "primary" ? colors.onBrand : colors.brand}
        />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          { writingDirection: isRTL ? "rtl" : "ltr" },
          variant === "secondary" && styles.buttonTextSecondary,
        ]}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

export function HeaderIconButton({
  label,
  onPress,
  testID,
  icon,
  variant = "primary",
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  icon: AppIconName;
  variant?: "primary" | "secondary";
}) {
  const { styles, colors } = useStyles();
  const primary = variant === "primary";
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      {...webLift}
      style={({ pressed }) => [
        styles.headerButton,
        !primary && styles.headerButtonSecondary,
        pressed && styles.buttonPressed,
      ]}
    >
      <AppIcon name={icon} size={18} color={primary ? colors.onBrand : colors.brand} />
    </PressableScale>
  );
}

/**
 * A lightweight action. `variant="outline"` draws a bordered, button-shaped chip — use it when
 * several actions sit side by side so each reads as its own tappable button. `tone="danger"`
 * marks destructive actions (delete/remove) in the danger colour.
 */
export function TextButton({
  label,
  onPress,
  icon,
  testID,
  variant = "plain",
  tone = "default",
}: {
  label: string;
  onPress: () => void;
  icon?: AppIconName;
  testID?: string;
  variant?: "plain" | "outline";
  tone?: "default" | "danger";
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const outline = variant === "outline";
  const danger = tone === "danger";
  const tint = danger ? colors.danger : colors.brand;
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.textButton,
        outline && styles.textButtonOutline,
        outline && danger && styles.textButtonOutlineDanger,
        pressed && styles.buttonPressed,
      ]}
    >
      {/* Arrows/chevrons mirror in Arabic so "back" still points toward where you came from. */}
      {icon ? (
        <AppIcon name={directionalIcon(icon, isRTL)} size={outline ? 16 : 18} color={tint} />
      ) : null}
      <Text style={[styles.textButtonLabel, { color: tint }, readingDirection(isRTL)]}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function InfoRow({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID?: string;
}) {
  const { styles } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    <View style={[styles.infoRow, { direction: dir }]} testID={testID}>
      <Text style={[styles.infoLabel, readingDirection(isRTL)]}>{label}</Text>
      <Text style={[styles.infoValue, { textAlign: endAlign(isRTL), writingDirection: "auto" }]}>
        {value}
      </Text>
    </View>
  );
}

export function Divider(props: { style?: ViewStyle }) {
  const { styles } = useStyles();
  return <View style={[styles.divider, props.style]} />;
}

export function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  const { styles } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    <View style={[styles.sectionHeading, { direction: dir }]}>
      <View style={styles.sectionHeadingMain}>
        <Text style={[styles.sectionTitle, readingDirection(isRTL)]}>{title}</Text>
      </View>
      {detail ? (
        <Text style={[styles.sectionDetail, readingDirection(isRTL)]}>{detail}</Text>
      ) : null}
    </View>
  );
}

/**
 * A quiet, plain card with a small title — the calm default for grouping facts on detail screens.
 * No tint, no icon tile, no subtitle: the content carries the meaning.
 */
export function DetailCard({
  title,
  action,
  children,
  testID,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  testID?: string;
}) {
  const { styles } = useStyles();
  const { isRTL, dir } = useI18n();
  return (
    <View testID={testID} style={[styles.surface, styles.detailCard]}>
      {title || action ? (
        <View style={[styles.detailCardHeader, { direction: dir }]}>
          {title ? (
            <Text style={[styles.detailCardTitle, readingDirection(isRTL)]}>{title}</Text>
          ) : (
            <View />
          )}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/**
 * Secondary information folded behind a single quiet "More details" line. Keeps every fact one tap
 * away without putting it on the first screen.
 */
export function Disclosure({
  label,
  children,
  testID,
  defaultOpen = false,
}: {
  label: string;
  children: ReactNode;
  testID?: string;
  defaultOpen?: boolean;
}) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={styles.disclosure}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [
          styles.disclosureTrigger,
          { direction: dir },
          pressed && styles.buttonPressed,
        ]}
      >
        <Text style={[styles.disclosureLabel, readingDirection(isRTL)]}>{label}</Text>
        <AppIcon name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.inkSubtle} />
      </Pressable>
      {open ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  badge,
  action,
}: {
  icon: AppIconName;
  title: string;
  message: string;
  badge?: string;
  action?: ReactNode;
}) {
  const { styles, colors } = useStyles();
  return (
    <Animated.View entering={enter()} style={styles.emptyState} {...webRise()}>
      {/* A layered, illustration-style mark: two concentric halo rings behind the icon tile with a
          small accent dot — more crafted and premium than a lone icon, with no image asset. */}
      <View style={styles.emptyArt}>
        <View style={styles.emptyHaloOuter} />
        <View style={styles.emptyHaloInner} />
        <View style={styles.emptyIcon}>
          <AppIcon name={icon} size={32} color={colors.brand} />
        </View>
        <View style={styles.emptyArtDot} />
      </View>
      {badge ? <Badge label={badge} tone="warning" /> : null}
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </Animated.View>
  );
}

/**
 * A field label with an optional "required" marker. When `onToggleInfo` is given, a small ⓘ sits
 * after the label: guidance stays one tap away instead of a paragraph under every field.
 */
export function FieldLabel({
  label,
  required,
  infoOpen,
  onToggleInfo,
  infoTestID,
}: {
  label: string;
  required?: boolean;
  infoOpen?: boolean;
  onToggleInfo?: () => void;
  infoTestID?: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL, t, dir } = useI18n();
  const text = (
    <Text style={[styles.fieldLabel, readingDirection(isRTL)]}>
      {label}
      {required ? <Text style={styles.requiredMark}> *</Text> : null}
    </Text>
  );
  if (!onToggleInfo) return text;
  return (
    <View style={[styles.fieldLabelRow, { direction: dir }]}>
      {text}
      <Pressable
        testID={infoTestID}
        accessibilityRole="button"
        accessibilityLabel={t("common.moreInfo")}
        accessibilityState={{ expanded: !!infoOpen }}
        hitSlop={10}
        onPress={onToggleInfo}
        style={({ pressed }) => [styles.infoButton, pressed && styles.buttonPressed]}
      >
        <AppIcon
          name={infoOpen ? "information" : "information-outline"}
          size={16}
          color={infoOpen ? colors.brand : colors.inkSubtle}
        />
      </Pressable>
    </View>
  );
}

/** Field guidance revealed by the label's ⓘ. */
function FieldHint({ hint, open, testID }: { hint?: string; open: boolean; testID?: string }) {
  const { styles } = useStyles();
  const { isRTL } = useI18n();
  if (!hint || !open) return null;
  return (
    <Text testID={testID} style={[styles.fieldHint, readingDirection(isRTL)]}>
      {hint}
    </Text>
  );
}

/** An inline, below-the-field validation message with an alert icon. Renders nothing when empty. */
export function FieldError({ message, testID }: { message?: string | null; testID?: string }) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  if (!message) return null;
  return (
    <View style={[styles.fieldError, { direction: dir }]} testID={testID}>
      <AppIcon name="alert-circle-outline" size={14} color={colors.danger} />
      <Text style={[styles.fieldErrorText, readingDirection(isRTL)]}>{message}</Text>
    </View>
  );
}

/** A labelled whole-number input. The raw string is owned by the caller so it can validate before use. */
export function NumberField({
  label,
  value,
  onChangeText,
  placeholder,
  testID,
  editable = true,
  required,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  testID?: string;
  editable?: boolean;
  required?: boolean;
  error?: string | null;
  /** Helper text shown below the field when there is no error. */
  hint?: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const [hintOpen, setHintOpen] = useState(false);
  return (
    <View style={styles.field}>
      <FieldLabel
        label={label}
        required={required}
        infoOpen={hintOpen}
        onToggleInfo={hint ? () => setHintOpen((open) => !open) : undefined}
        infoTestID={testID ? `${testID}-info` : undefined}
      />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        style={[
          styles.input,
          readingDirection(isRTL),
          !editable && styles.inputDisabled,
          error ? styles.inputError : null,
        ]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="number-pad"
        inputMode="numeric"
        placeholder={placeholder}
        placeholderTextColor={colors.inkSubtle}
      />
      <FieldError message={error} testID={testID ? `${testID}-error` : undefined} />
      {!error ? (
        <FieldHint hint={hint} open={hintOpen} testID={testID ? `${testID}-hint` : undefined} />
      ) : null}
    </View>
  );
}

/** A labelled free-text input. `multiline` turns it into a short text area (e.g. a description). */
export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  testID,
  multiline = false,
  autoCapitalize,
  required,
  error,
  hint,
  secure = false,
  numeric = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  testID?: string;
  multiline?: boolean;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  required?: boolean;
  error?: string | null;
  /** Optional helper text shown below the field when there is no error — gentle inline guidance. */
  hint?: string;
  /** Mask the value (secrets such as a POS PIN). Never stored or logged by the field. */
  secure?: boolean;
  /** Prefer a numeric keypad. Purely a keyboard hint: the value is never filtered or truncated. */
  numeric?: boolean;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const [hintOpen, setHintOpen] = useState(false);
  return (
    <View style={styles.field}>
      <FieldLabel
        label={label}
        required={required}
        infoOpen={hintOpen}
        onToggleInfo={hint ? () => setHintOpen((open) => !open) : undefined}
        infoTestID={testID ? `${testID}-info` : undefined}
      />
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        style={[
          styles.input,
          readingDirection(isRTL),
          multiline && styles.inputMultiline,
          error ? styles.inputError : null,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkSubtle}
        multiline={multiline}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secure}
        keyboardType={numeric ? "number-pad" : undefined}
        autoComplete={secure ? "off" : undefined}
        autoCorrect={secure ? false : undefined}
      />
      {error ? (
        <FieldError message={error} testID={testID ? `${testID}-error` : undefined} />
      ) : (
        <FieldHint hint={hint} open={hintOpen} testID={testID ? `${testID}-hint` : undefined} />
      )}
    </View>
  );
}

/**
 * A square checkbox with an optional inline label. Selecting it is not a mutation — it only updates
 * caller-owned form state. Works identically on web and native.
 */
export function Checkbox({
  checked,
  onChange,
  label,
  testID,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  testID?: string;
  disabled?: boolean;
}) {
  const { styles, colors } = useStyles();
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => [styles.checkRow, pressed && styles.buttonPressed]}
    >
      <View
        style={[styles.checkBox, checked && styles.checkBoxOn, disabled && styles.checkBoxOff]}
        {...webAnim}
      >
        {checked ? <AppIcon name="check-bold" size={14} color={colors.onBrand} /> : null}
      </View>
      {label ? <Text style={styles.checkLabel}>{label}</Text> : null}
    </PressableScale>
  );
}

/**
 * A pill switch with an animated knob and an optional inline label. Toggling it is caller-owned
 * local state, never a direct mutation. The knob glides via the global `[data-anim]` web transition.
 */
export function Toggle({
  value,
  onValueChange,
  label,
  description,
  testID,
  disabled,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  label?: string;
  description?: string;
  testID?: string;
  disabled?: boolean;
}) {
  const { styles, colors } = useStyles();
  // Phones slide the knob and blend the track colour; the web build does the same with CSS.
  const native = Platform.OS !== "web";
  const progress = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    progress.set(withSpring(value ? 1 : 0, spring.settle));
  }, [value, progress]);
  // Web theme colours are CSS variables, which cannot be blended, so the blend is phones-only.
  const trackMotion = useAnimatedStyle(() =>
    native
      ? {
          backgroundColor: interpolateColor(
            progress.get(),
            [0, 1],
            [colors.borderStrong, colors.brand],
          ),
        }
      : {},
  );
  const knobMotion = useAnimatedStyle(() => ({
    transform: [{ translateX: 20 * progress.get() }],
  }));
  const body = (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.toggleControl, pressed && styles.buttonPressed]}
    >
      <Animated.View
        style={[
          styles.toggleTrack,
          native ? trackMotion : value && styles.toggleTrackOn,
          disabled && styles.toggleDisabled,
        ]}
        {...webAnim}
      >
        <Animated.View
          style={[styles.toggleKnob, native ? knobMotion : value && styles.toggleKnobOn]}
          {...webAnim}
        />
      </Animated.View>
    </Pressable>
  );
  if (!label && !description) return body;
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleCopy}>
        {label ? <Text style={styles.toggleLabel}>{label}</Text> : null}
        {description ? <Text style={styles.toggleDescription}>{description}</Text> : null}
      </View>
      {body}
    </View>
  );
}

/**
 * A two-step confirmation button for destructive/irreversible-feeling actions (e.g. archiving a
 * product). The first press arms it and shows a confirm label; the second press within the same mount
 * invokes the action. Works uniformly on web and native (no reliance on a native Alert).
 */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
  testID,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const [armed, setArmed] = useState(false);
  const { t } = useI18n();
  return (
    <View style={{ gap: 6 }}>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => {
          if (armed) {
            setArmed(false);
            haptic("success");
            onConfirm();
          } else {
            haptic("warning");
            setArmed(true);
          }
        }}
        style={({ pressed }) => [
          styles.button,
          styles.buttonDanger,
          armed && styles.buttonDangerArmed,
          disabled && styles.buttonDisabled,
          pressed && styles.buttonPressed,
        ]}
      >
        <AppIcon
          name={armed ? "alert-outline" : "trash-can-outline"}
          size={18}
          color={colors.onBrand}
        />
        <Text style={styles.buttonText}>{armed ? confirmLabel : label}</Text>
      </PressableScale>
      {armed ? <TextButton label={t("common.cancel")} onPress={() => setArmed(false)} /> : null}
    </View>
  );
}

/**
 * A modal confirmation dialog for destructive or easily-missed actions (e.g. signing out). Unlike the
 * inline {@link ConfirmButton}, this presents a focused overlay the user must explicitly act on, so an
 * accidental tap can't carry through. Works on web and native via RN {@link Modal}. Controlled: the
 * caller owns `visible` and both outcomes.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = "danger",
  icon = "alert-outline",
  onConfirm,
  onCancel,
  testID,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "brand";
  icon?: AppIconName;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}) {
  const { colors, styles } = useStyles();
  const { t, dir } = useI18n();
  const accent = tone === "danger" ? colors.danger : colors.brand;
  // Phones: the card settles in from slightly smaller while the backdrop fades (web keeps the fade).
  const native = Platform.OS !== "web";
  const appear = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    appear.set(visible ? withSpring(1, spring.settle) : 0);
  }, [visible, appear]);
  const cardMotion = useAnimatedStyle(() =>
    native ? { opacity: appear.get(), transform: [{ scale: 0.94 + 0.06 * appear.get() }] } : {},
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.dialogOverlay} accessibilityLabel={cancelLabel} onPress={onCancel}>
        {/* Inner press is swallowed so tapping the card never dismisses; only the scrim / Cancel do. */}
        <AnimatedPressable
          testID={testID}
          style={[styles.dialogCard, { direction: dir }, cardMotion]}
          onPress={() => {}}
        >
          <View
            style={[
              styles.dialogIcon,
              { backgroundColor: tone === "danger" ? colors.dangerSoft : colors.brandSoft },
            ]}
          >
            <AppIcon name={icon} size={24} color={accent} />
          </View>
          <Text style={styles.dialogTitle}>{title}</Text>
          <Text style={styles.dialogMessage}>{message}</Text>
          <View style={styles.dialogActions}>
            <PressableScale
              testID={testID ? `${testID}-cancel` : undefined}
              accessibilityRole="button"
              onPress={onCancel}
              style={({ pressed }) => [styles.dialogCancel, pressed && styles.buttonPressed]}
            >
              <Text style={styles.dialogCancelText}>{cancelLabel ?? t("common.cancel")}</Text>
            </PressableScale>
            <PressableScale
              testID={testID ? `${testID}-confirm` : undefined}
              accessibilityRole="button"
              onPress={() => {
                haptic(tone === "danger" ? "warning" : "success");
                onConfirm();
              }}
              style={({ pressed }) => [
                styles.dialogConfirm,
                { backgroundColor: accent },
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.dialogConfirmText}>{confirmLabel}</Text>
            </PressableScale>
          </View>
        </AnimatedPressable>
      </Pressable>
    </Modal>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** Lists longer than this collapse into a field that opens a picker sheet instead of laying out inline. */
export const SELECT_INLINE_LIMIT = 6;
/** Picker sheets with more options than this get a search box. */
const SELECT_SEARCH_LIMIT = 8;

/**
 * A labelled list-of-options selector (no native picker dependency). Short lists stay inline as radio
 * options; long, data-driven lists (products, variants, brands, suppliers, locations…) collapse into a
 * themed field that opens a searchable sheet, so a form never turns into a page-long radio list.
 * Selecting an option is not a mutation — it only updates local form state.
 */
export function SelectField({
  label,
  options,
  selected,
  onSelect,
  testIDPrefix,
  emptyLabel,
  required,
  error,
  placeholder,
  variant = "list",
}: {
  /** "chips": a short list renders as one scrollable row of chips instead of stacked radio rows. */
  variant?: "list" | "chips";
  label: string;
  options: SelectOption[];
  selected: string | null;
  onSelect: (value: string) => void;
  testIDPrefix?: string;
  emptyLabel?: string;
  required?: boolean;
  error?: string | null;
  placeholder?: string;
}) {
  const { styles, colors } = useStyles();
  const { t, isRTL, dir } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const collapsed = options.length > SELECT_INLINE_LIMIT;
  const selectedOption = options.find((option) => option.value === selected);
  const normalized = query.trim().toLowerCase();
  const sheetOptions = normalized
    ? options.filter((option) => option.label.toLowerCase().includes(normalized))
    : options;

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  const renderOptions = (list: readonly SelectOption[], afterSelect?: () => void) => (
    <View style={{ gap: 8 }}>
      {list.map((option) => {
        const isSelected = option.value === selected;
        return (
          <PressableScale
            key={option.value}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected, disabled: option.disabled }}
            disabled={option.disabled}
            onPress={() => {
              onSelect(option.value);
              afterSelect?.();
            }}
            style={({ pressed }) => [
              styles.option,
              isSelected && styles.optionSelected,
              option.disabled && styles.optionDisabled,
              pressed && styles.buttonPressed,
            ]}
          >
            <View style={[styles.optionRadio, isSelected && styles.optionRadioOn]} {...webAnim}>
              {isSelected ? <View style={styles.optionRadioDot} /> : null}
            </View>
            <Text
              style={[
                styles.optionText,
                readingDirection(isRTL),
                isSelected && styles.optionTextSelected,
              ]}
            >
              {option.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );

  return (
    <View style={[styles.field, { direction: dir }]}>
      <FieldLabel label={label} required={required} />
      {options.length === 0 ? (
        <Text style={styles.body}>{emptyLabel ?? t("common.noOptions")}</Text>
      ) : variant === "chips" && !collapsed ? (
        <FilterChips
          options={options.map((option) => ({ value: option.value, label: option.label }))}
          selected={selected ?? ""}
          onSelect={(value) => onSelect(value)}
          testIDPrefix={testIDPrefix}
        />
      ) : collapsed ? (
        <PressableScale
          testID={testIDPrefix ? `${testIDPrefix}-trigger` : undefined}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={selectedOption?.label}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.selectTrigger,
            error ? styles.selectTriggerError : null,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.selectTriggerText,
              readingDirection(isRTL),
              !selectedOption && styles.selectTriggerPlaceholder,
            ]}
          >
            {selectedOption?.label ?? placeholder ?? t("common.choose")}
          </Text>
          <AppIcon name="chevron-down" size={20} color={colors.inkSubtle} />
        </PressableScale>
      ) : (
        renderOptions(options)
      )}
      <FieldError message={error} testID={testIDPrefix ? `${testIDPrefix}-error` : undefined} />
      {collapsed ? (
        <BottomSheet
          visible={open}
          onClose={close}
          overlayStyle={styles.sheetOverlay}
          overlayLabel={t("common.close")}
          testID={testIDPrefix ? `${testIDPrefix}-sheet` : undefined}
          sheetStyle={[styles.sheetCard, { direction: dir }]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, readingDirection(isRTL)]}>{label}</Text>
            <Pressable
              testID={testIDPrefix ? `${testIDPrefix}-close` : undefined}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              hitSlop={8}
              onPress={close}
              style={({ pressed }) => [styles.sheetClose, pressed && styles.buttonPressed]}
            >
              <AppIcon name="close" size={22} color={colors.inkMuted} />
            </Pressable>
          </View>
          {options.length > SELECT_SEARCH_LIMIT ? (
            <SearchField
              testID={testIDPrefix ? `${testIDPrefix}-search` : undefined}
              value={query}
              onChangeText={setQuery}
            />
          ) : null}
          <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
            {sheetOptions.length === 0 ? (
              <Text style={styles.body}>{t("common.noResultsBody", { query: query.trim() })}</Text>
            ) : (
              renderOptions(sheetOptions, close)
            )}
          </ScrollView>
        </BottomSheet>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const badgeStyles = StyleSheet.create({
    neutral: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
    brand: { backgroundColor: colors.brandSoft, borderColor: colors.brandSoftStrong },
    success: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
    warning: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
    danger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
    online: { backgroundColor: colors.infoSoft, borderColor: colors.infoBorder },
    pos: { backgroundColor: colors.channelPosSoft, borderColor: colors.channelPosBorder },
  });

  const badgeTextStyles = StyleSheet.create({
    neutral: { color: colors.inkMuted },
    brand: { color: colors.brand },
    success: { color: colors.success },
    warning: { color: colors.warning },
    danger: { color: colors.danger },
    online: { color: colors.info },
    pos: { color: colors.channelPos },
  });

  const badgeDotColor = {
    neutral: colors.inkSubtle,
    brand: colors.brand,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    online: colors.info,
    pos: colors.channelPos,
  } as const;

  const surfaceToneStyles = StyleSheet.create({
    default: { backgroundColor: colors.surface },
    muted: { backgroundColor: colors.surfaceMuted },
    // Calm by default: emphasis tones no longer tint whole cards. Colour is reserved for status and
    // the primary action, so these render as plain surfaces.
    brand: { backgroundColor: colors.surface },
    accent: { backgroundColor: colors.surface },
  });

  const noticeStyles = StyleSheet.create({
    info: { backgroundColor: colors.surfaceMuted, borderColor: colors.borderSoft },
    success: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
    warning: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
    danger: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  });

  const noticeInk = {
    info: colors.inkMuted,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  } as const;

  // Tonal borders also provide the stronger fill behind notice icons.
  const noticeIconBg = {
    info: "transparent",
    success: colors.successBorder,
    warning: colors.warningBorder,
    danger: colors.dangerBorder,
  } as const;

  const styles = StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.canvas },
    keyboardAvoider: { flex: 1 },
    container: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xl,
    },
    scrollContent: {
      alignItems: "center",
      padding: spacing.xl,
      paddingBottom: layout.navigationClearance + spacing.xl,
    },
    scrollContentWithAction: { paddingBottom: layout.navigationClearance + 96 },
    page: { width: "100%", maxWidth: layout.contentMaxWidth, gap: spacing.lg },
    pageWide: { maxWidth: layout.wideContentMaxWidth },
    // Recycled list (phones): header, rows and footer share the page's width and side padding.
    listHeader: {
      alignSelf: "center",
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.md,
    },
    listCell: {
      width: "100%",
      maxWidth: layout.contentMaxWidth,
      alignSelf: "center",
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.md,
    },
    listFooter: {
      alignItems: "center",
      paddingHorizontal: spacing.xl,
      paddingBottom: layout.navigationClearance + spacing.xl,
    },
    listFooterWithAction: { paddingBottom: layout.navigationClearance + 96 },
    persistentActionLayer: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: layout.navigationClearance + spacing.sm,
      alignItems: "center",
      paddingHorizontal: spacing.xl,
    },
    persistentActionContent: { width: "100%", maxWidth: layout.contentMaxWidth },
    pullIndicator: {
      position: "absolute",
      top: spacing.md,
      alignSelf: "center",
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceRaised,
      ...shadows.raised,
    },
    persistentActionContentWide: { maxWidth: layout.wideContentMaxWidth },
    unsavedBar: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      paddingVertical: spacing.sm,
      paddingStart: spacing.lg,
      paddingEnd: spacing.sm,
      backgroundColor: colors.surfaceRaised,
      ...shadows.raised,
    },
    unsavedBarText: { flex: 1, color: colors.ink, ...typography.bodySmall, fontWeight: "600" },
    unsavedBarButton: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      backgroundColor: colors.brand,
    },
    unsavedBarButtonText: { color: colors.onBrand, ...typography.bodySmall, fontWeight: "800" },
    actionDock: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
      padding: spacing.sm,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
      ...shadows.raised,
    },
    actionDockButton: {
      flex: 1,
      minWidth: 0,
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    actionDockButtonPrimary: { backgroundColor: colors.brand },
    actionDockLabel: {
      flexShrink: 1,
      color: colors.brand,
      ...typography.caption,
      fontWeight: "800",
    },
    actionDockLabelPrimary: { color: colors.onBrand },
    pageHeader: { gap: spacing.md, marginBottom: spacing.sm },
    pageHeaderRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    pageHeaderMain: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.md,
    },
    pageHeaderBack: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
      backgroundColor: colors.brandSoft,
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
    },
    pageHeaderCopy: { flex: 1, minWidth: 0, alignItems: "stretch", gap: 3 },
    pageHeaderMeta: {
      minHeight: 18,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    pageHeaderAction: {
      maxWidth: "100%",
      flexShrink: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: spacing.xs,
      borderWidth: 1,
      borderColor: colors.borderSoft,
      borderRadius: radius.lg,
      padding: 4,
      backgroundColor: colors.surfaceRaised,
      ...shadows.card,
    },
    pageHeaderRule: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    pageHeaderRuleAccent: {
      width: 44,
      height: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
    },
    pageHeaderRuleLine: { flex: 1, height: 1, backgroundColor: colors.borderSoft },
    surface: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: spacing.md,
      backgroundColor: colors.surface,
    },
    formSection: {
      width: "100%",
      maxWidth: layout.formMaxWidth,
      alignSelf: "center",
      gap: spacing.lg,
    },
    formSectionHeader: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
    formSectionIcon: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
    },
    formSectionCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
    sectionDescription: { color: colors.inkMuted, ...typography.caption },
    notice: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.md,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.md,
    },
    noticeIcon: {
      width: 28,
      height: 28,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
    },
    noticeCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
    noticeTitle: { ...typography.cardTitle },
    noticeMessage: { ...typography.bodySmall },
    noticeAction: { marginTop: spacing.xs },
    searchField: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      backgroundColor: colors.surface,
    },
    searchInput: { flex: 1, minHeight: 48, color: colors.ink, fontSize: 16, fontWeight: "500" },
    clearSearch: {
      minWidth: layout.touchTarget,
      minHeight: layout.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    filterChips: { gap: spacing.sm, paddingVertical: spacing.xs },
    filterChip: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.lg,
      backgroundColor: colors.surface,
    },
    filterChipActive: { borderColor: colors.brand, backgroundColor: colors.brand },
    filterChipText: { color: colors.inkMuted, ...typography.label, fontWeight: "700" },
    filterChipTextActive: { color: colors.onBrand },
    filterChipCount: {
      minWidth: 20,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
    },
    filterChipCountActive: { backgroundColor: colors.onBrandVeilStrong },
    filterChipCountText: { color: colors.inkMuted, ...typography.micro, fontWeight: "800" },
    filterChipCountTextActive: { color: colors.onBrand },
    accordionTrigger: {
      minHeight: 60,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      padding: spacing.md,
      backgroundColor: colors.surface,
    },
    accordionTriggerExpanded: {
      borderColor: colors.brandSoftStrong,
      backgroundColor: colors.brandSoft,
    },
    accordionIcon: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    accordionIconExpanded: { backgroundColor: colors.brand },
    accordionCopy: { flex: 1, minWidth: 0, gap: 2 },
    accordionTitle: { color: colors.ink, ...typography.cardTitle },
    accordionDescription: { color: colors.inkMuted, ...typography.caption },
    metricCard: {
      flexGrow: 1,
      flexBasis: "30%",
      minWidth: 120,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: spacing.xs,
      backgroundColor: colors.surface,
      ...shadows.card,
    },
    metricIcon: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
      backgroundColor: colors.brandSoft,
      marginBottom: spacing.xs,
    },
    metricValue: {
      color: colors.ink,
      ...typography.metric,
      fontWeight: "800",
      letterSpacing: -0.4,
    },
    metricLabel: { color: colors.inkMuted, ...typography.caption, flexShrink: 1 },
    summaryStrip: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.sm,
      padding: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
    },
    summaryMetric: {
      flexGrow: 1,
      flexBasis: 150,
      minHeight: 54,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
    },
    summaryMetricIcon: {
      width: 34,
      height: 34,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
    },
    summaryMetricCopy: { flex: 1, minWidth: 0, gap: 1 },
    summaryMetricValue: { color: colors.ink, ...typography.cardTitle, fontWeight: "800" },
    summaryMetricLabel: { color: colors.inkMuted, ...typography.micro, fontWeight: "700" },
    responsiveList: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
    responsiveListItem: { width: "100%" },
    responsiveListItemWide: { width: "48.8%", flexGrow: 1 },
    badge: {
      alignSelf: "flex-start",
      // Long localized statuses wrap inside the pill instead of pushing past the row/card edge.
      maxWidth: "100%",
      flexShrink: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 1,
      borderRadius: radius.pill,
      paddingVertical: 4,
      paddingHorizontal: spacing.md,
    },
    readOnlyChip: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingVertical: 3,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    readOnlyChipText: {
      color: colors.inkSubtle,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 0.5,
      textTransform: "uppercase",
    },
    badgeDot: { width: 6, height: 6, borderRadius: radius.pill },
    badgeText: {
      flexShrink: 1,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 0.6,
      textTransform: "uppercase",
    },
    row: {
      minHeight: 72,
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      padding: spacing.lg,
      gap: spacing.md,
      backgroundColor: colors.surfaceRaised,
      ...shadows.card,
    },
    rowInteractive: {},
    rowContent: { flex: 1, minWidth: 0, gap: spacing.sm },
    rowCompact: { minHeight: 62, padding: spacing.md, borderRadius: radius.md },
    rowContentCompact: { gap: spacing.xs },
    rowPressed: { opacity: 0.9, transform: [{ scale: 0.992 }] },
    card: {
      width: "100%",
      maxWidth: 460,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      padding: spacing.xxl,
      gap: spacing.lg,
      ...shadows.raised,
    },
    eyebrow: {
      color: colors.accent,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 1.6,
      textTransform: "uppercase",
    },
    title: { color: colors.ink, ...typography.sectionTitle },
    pageTitle: { width: "100%", flexShrink: 1, color: colors.ink, ...typography.pageTitle },
    body: { color: colors.inkMuted, ...typography.body },
    loadingPage: {
      flexGrow: 1,
      minHeight: 320,
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.lg,
      padding: spacing.xl,
    },
    loadingPageCaption: { textAlign: "center" },
    loadingSection: { minHeight: 220, flexGrow: 0 },
    loadingInlineLogo: { paddingVertical: spacing.md, alignItems: "flex-start" },
    loadingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceMuted,
      padding: spacing.lg,
    },
    badgeHolder: { alignSelf: "flex-start", maxWidth: "100%", flexShrink: 1 },
    loadingCaption: { color: colors.inkSubtle, ...typography.caption, fontWeight: "600" },
    button: {
      minHeight: 52,
      flexDirection: "row",
      justifyContent: "center",
      gap: spacing.sm,
      backgroundColor: colors.brand,
      borderRadius: radius.md,
      paddingVertical: 14,
      paddingHorizontal: spacing.xl,
      alignItems: "center",
      ...shadows.card,
    },
    buttonSecondary: {
      backgroundColor: colors.brandSoft,
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
      shadowOpacity: 0,
      elevation: 0,
    },
    buttonPressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
    buttonDisabled: { opacity: 0.45 },
    buttonDanger: { backgroundColor: colors.danger },
    dialogOverlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xl,
      backgroundColor: "rgba(33, 28, 24, 0.45)",
    },
    dialogCard: {
      width: "100%",
      maxWidth: 400,
      alignItems: "center",
      gap: spacing.sm,
      padding: spacing.xxl,
      borderRadius: radius.xl,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.raised,
    },
    dialogIcon: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      marginBottom: spacing.xs,
    },
    dialogTitle: { color: colors.ink, ...typography.sectionTitle, textAlign: "center" },
    dialogMessage: {
      color: colors.inkMuted,
      ...typography.bodySmall,
      fontWeight: "500",
      textAlign: "center",
    },
    dialogActions: {
      flexDirection: "row",
      gap: spacing.sm,
      marginTop: spacing.md,
      width: "100%",
    },
    dialogCancel: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
    },
    dialogCancelText: {
      color: colors.inkMuted,
      ...typography.body,
      fontWeight: "800",
      textAlign: "center",
    },
    dialogConfirm: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
    },
    dialogConfirmText: {
      color: colors.onBrand,
      ...typography.body,
      fontWeight: "800",
      textAlign: "center",
    },
    buttonDangerArmed: { backgroundColor: colors.accentStrong },
    buttonText: {
      flexShrink: 1,
      textAlign: "center",
      color: colors.onBrand,
      ...typography.body,
      fontWeight: "800",
      letterSpacing: 0.2,
    },
    buttonTextSecondary: { color: colors.brand },
    headerButton: {
      width: 42,
      minHeight: 42,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brand,
      ...shadows.card,
    },
    headerButtonSecondary: {
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
      backgroundColor: colors.brandSoft,
      shadowOpacity: 0,
      elevation: 0,
    },
    textButton: {
      minHeight: 40,
      alignSelf: "flex-start",
      // Never push past the card edge: shrink and wrap inside narrow rows (long Arabic labels).
      flexShrink: 1,
      maxWidth: "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    textButtonOutline: {
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceRaised,
    },
    textButtonOutlineDanger: {
      borderColor: colors.dangerBorder,
      backgroundColor: colors.dangerSoft,
    },
    textButtonLabel: {
      flexShrink: 1,
      color: colors.brand,
      ...typography.bodySmall,
      fontWeight: "800",
    },
    infoRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      gap: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSoft,
    },
    infoLabel: {
      flexShrink: 1,
      maxWidth: "55%",
      color: colors.inkMuted,
      ...typography.bodySmall,
      fontWeight: "600",
    },
    infoValue: {
      color: colors.ink,
      ...typography.bodySmall,
      fontWeight: "700",
      flexShrink: 1,
    },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
    sectionHeading: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
      marginTop: spacing.md,
      marginBottom: spacing.xs,
    },
    sectionHeadingMain: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    sectionTitle: { flexShrink: 1, color: colors.ink, ...typography.sectionTitle },
    sectionDetail: {
      flexShrink: 1,
      maxWidth: "50%",
      color: colors.inkSubtle,
      ...typography.caption,
      fontWeight: "700",
    },
    detailCard: { gap: spacing.xs, shadowOpacity: 0, elevation: 0 },
    detailCardHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
      marginBottom: spacing.xs,
    },
    detailCardTitle: {
      flexShrink: 1,
      color: colors.inkMuted,
      ...typography.label,
      fontWeight: "700",
    },
    disclosure: { gap: spacing.sm },
    disclosureTrigger: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.xs,
    },
    disclosureLabel: {
      flexShrink: 1,
      color: colors.inkMuted,
      ...typography.bodySmall,
      fontWeight: "700",
    },
    disclosureBody: { gap: spacing.md },
    emptyState: {
      alignItems: "center",
      paddingHorizontal: spacing.xxl,
      paddingVertical: 48,
      gap: spacing.md,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      ...shadows.card,
    },
    emptyArt: {
      width: 128,
      height: 128,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: spacing.xs,
    },
    emptyHaloOuter: {
      position: "absolute",
      width: 128,
      height: 128,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.borderSoft,
      backgroundColor: colors.canvasWarm,
    },
    emptyHaloInner: {
      position: "absolute",
      width: 98,
      height: 98,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
      backgroundColor: colors.brandSoft,
    },
    emptyIcon: {
      width: 68,
      height: 68,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.brandSoftStrong,
      ...shadows.card,
    },
    emptyArtDot: {
      position: "absolute",
      top: 16,
      right: 20,
      width: 14,
      height: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      borderWidth: 3,
      borderColor: colors.surface,
    },
    emptyTitle: { color: colors.ink, ...typography.sectionTitle, textAlign: "center" },
    emptyMessage: {
      maxWidth: 380,
      color: colors.inkMuted,
      ...typography.body,
      fontWeight: "500",
      lineHeight: 23,
      textAlign: "center",
    },
    emptyAction: { width: "100%", maxWidth: 280, marginTop: spacing.sm },
    field: { gap: spacing.sm },
    fieldLabel: { flexShrink: 1, color: colors.ink, ...typography.label, fontWeight: "700" },
    fieldLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    infoButton: {
      minWidth: 28,
      minHeight: 28,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
    },
    requiredMark: { color: colors.danger, fontWeight: "800" },
    fieldError: { flexDirection: "row", alignItems: "center", gap: 6 },
    fieldErrorText: {
      flex: 1,
      color: colors.danger,
      ...typography.label,
      fontWeight: "600",
      lineHeight: 18,
    },
    fieldHint: {
      color: colors.inkSubtle,
      ...typography.caption,
      fontWeight: "500",
      lineHeight: 17,
    },
    input: {
      minHeight: 52,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      paddingVertical: 12,
      paddingHorizontal: 14,
      fontSize: 16,
      color: colors.ink,
      backgroundColor: colors.surfaceRaised,
    },
    inputDisabled: { backgroundColor: colors.surfaceMuted, color: colors.inkSubtle },
    inputError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
    inputMultiline: { minHeight: 96, textAlignVertical: "top" },
    checkRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    checkBox: {
      width: 24,
      height: 24,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 7,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surfaceRaised,
    },
    checkBoxOn: { backgroundColor: colors.brand, borderColor: colors.brand },
    checkBoxOff: { opacity: 0.5 },
    checkLabel: { flex: 1, color: colors.ink, ...typography.body, fontWeight: "600" },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.lg,
    },
    toggleCopy: { flex: 1, minWidth: 0, gap: 2 },
    toggleLabel: { color: colors.ink, ...typography.body, fontWeight: "700" },
    toggleDescription: { color: colors.inkMuted, ...typography.caption },
    toggleControl: { padding: 2 },
    toggleTrack: {
      width: 48,
      height: 28,
      borderRadius: radius.pill,
      backgroundColor: colors.borderStrong,
      padding: 3,
      justifyContent: "center",
    },
    toggleTrackOn: { backgroundColor: colors.brand },
    toggleDisabled: { opacity: 0.5 },
    toggleKnob: {
      width: 22,
      height: 22,
      borderRadius: radius.pill,
      // A light disc in both themes — reads on the dark (off) track and the brand (on) track alike.
      backgroundColor: colors.white,
      ...shadows.card,
    },
    toggleKnobOn: { transform: [{ translateX: 20 }] },
    option: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingVertical: 13,
      paddingHorizontal: 14,
      backgroundColor: colors.surface,
    },
    optionSelected: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    optionDisabled: { opacity: 0.45 },
    optionRadio: {
      width: 20,
      height: 20,
      borderRadius: radius.pill,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceRaised,
    },
    optionRadioOn: { borderColor: colors.brand },
    optionRadioDot: {
      width: 10,
      height: 10,
      borderRadius: radius.pill,
      backgroundColor: colors.brand,
    },
    optionText: { flex: 1, color: colors.inkMuted, ...typography.body, fontWeight: "600" },
    optionTextSelected: { color: colors.brand, fontWeight: "800" },
    selectTrigger: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      backgroundColor: colors.surface,
    },
    selectTriggerError: { borderColor: colors.danger },
    selectTriggerText: { flex: 1, color: colors.ink, ...typography.body, fontWeight: "600" },
    selectTriggerPlaceholder: { color: colors.inkSubtle, fontWeight: "500" },
    sheetOverlay: {
      flex: 1,
      justifyContent: "flex-end",
      alignItems: "center",
      backgroundColor: "rgba(33, 28, 24, 0.45)",
    },
    sheetCard: {
      width: "100%",
      maxWidth: 560,
      maxHeight: "82%",
      gap: spacing.md,
      padding: spacing.xl,
      paddingBottom: spacing.xxl,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.raised,
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    sheetTitle: { flex: 1, color: colors.ink, ...typography.sectionTitle },
    sheetClose: {
      minWidth: layout.touchTarget,
      minHeight: layout.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    sheetList: { flexGrow: 0 },
  });
  return {
    colors,
    badgeStyles,
    badgeTextStyles,
    badgeDotColor,
    surfaceToneStyles,
    noticeStyles,
    noticeInk,
    noticeIconBg,
    styles,
  };
});
