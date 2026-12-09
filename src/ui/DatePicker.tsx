import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { directionalIcon, useI18n } from "../i18n";
import { formatDate, formatDateTime } from "../i18n/format-date";
import { FieldError, FieldLabel } from "./components";
import {
  addMonths,
  firstWeekday,
  isOutsideBounds,
  monthWeeks,
  nextRangeSelection,
  parseDateTime,
  parseIsoDay,
  startOfMonth,
  toIsoDateTime,
  toIsoDay,
  todayIsoDay,
  wrap,
  type DayRange,
} from "./date-picker-model";
import { haptic } from "./haptics";
import { AppIcon } from "./Icon";
import { layout, radius, shadows, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";

/*
 * Themed date pickers that replace every typed "YYYY-MM-DD" field (the POS DatePicker's mobile twin).
 * A field looks like the app's other inputs; tapping it opens a bottom sheet with a calendar drawn from
 * the design tokens, so it follows the light/dark theme and flips for Arabic. Values in and out stay
 * plain strings — `YYYY-MM-DD` for days, an ISO instant for date + time — so callers' rules, request
 * builders and the API are unchanged.
 *
 * Test IDs (for `testID="x"`): trigger `x`, sheet `x-sheet`, days `x-day-YYYY-MM-DD`, month arrows
 * `x-prev` / `x-next`, month+year chooser `x-month-label` → `x-year-prev|next`, `x-month-0..11`,
 * actions `x-today`, `x-clear`, `x-apply`, time `x-hour-up|down`, `x-minute-up|down`.
 */

function localeTag(locale: string): string {
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
}

// ─── Fields ──────────────────────────────────────────────────────────────────────────────────────

export interface DateFieldProps {
  label: string;
  /** `YYYY-MM-DD`, or "" when nothing is chosen. */
  value: string;
  onChange: (value: string) => void;
  /** Inclusive `YYYY-MM-DD` bounds; days outside them cannot be picked. */
  min?: string;
  max?: string;
  placeholder?: string;
  required?: boolean;
  /** Offer a "Clear" action (for optional dates). */
  clearable?: boolean;
  error?: string | null;
  testID?: string;
}

/** One calendar day. Picking a day closes the sheet. */
export function DateField({
  label,
  value,
  onChange,
  min,
  max,
  placeholder,
  required,
  clearable,
  error,
  testID,
}: DateFieldProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const today = todayIsoDay();
  const pick = (iso: string) => {
    haptic("light");
    onChange(iso);
    setOpen(false);
  };
  return (
    <FieldShell label={label} required={required} error={error} testID={testID}>
      <Trigger
        testID={testID}
        label={label}
        text={parseIsoDay(value) ? formatDate(value) : null}
        placeholder={placeholder ?? t("datePicker.placeholder")}
        error={!!error}
        onPress={() => setOpen(true)}
      />
      <PickerSheet
        visible={open}
        title={label}
        testID={testID}
        onClose={() => setOpen(false)}
        footer={
          <>
            {clearable && value ? (
              <SheetAction
                testID={testID ? `${testID}-clear` : undefined}
                label={t("datePicker.clear")}
                onPress={() => {
                  onChange("");
                  setOpen(false);
                }}
              />
            ) : null}
            {!isOutsideBounds(today, min, max) ? (
              <SheetAction
                testID={testID ? `${testID}-today` : undefined}
                label={t("datePicker.today")}
                onPress={() => pick(today)}
              />
            ) : null}
          </>
        }
      >
        <Calendar
          key={open ? "open" : "closed"}
          initialMonth={value}
          min={min}
          max={max}
          testID={testID}
          dayState={(iso) => (iso === value ? "single" : "none")}
          onPick={pick}
        />
      </PickerSheet>
    </FieldShell>
  );
}

export interface DateRangeFieldProps {
  label: string;
  /** `YYYY-MM-DD` strings, "" when not chosen yet. */
  from: string;
  to: string;
  onChange: (range: DayRange) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  required?: boolean;
  error?: string | null;
  /** Open the calendar straight away (e.g. right after "Custom" is chosen). */
  initiallyOpen?: boolean;
  testID?: string;
}

/** A from → to period picked on one calendar: tap the first day, then the last, then Done. */
export function DateRangeField({
  label,
  from,
  to,
  onChange,
  min,
  max,
  placeholder,
  required,
  error,
  initiallyOpen = false,
  testID,
}: DateRangeFieldProps) {
  const { t, isRTL } = useI18n();
  const { styles, colors } = useStyles();
  const [open, setOpen] = useState(initiallyOpen);
  const [draft, setDraft] = useState<DayRange>({ from, to });
  const show = () => {
    setDraft({ from, to });
    setOpen(true);
  };
  const hasValue = !!parseIsoDay(from) && !!parseIsoDay(to);
  const text = hasValue
    ? from === to
      ? formatDate(from)
      : `${formatDate(from)}  ${isRTL ? "←" : "→"}  ${formatDate(to)}`
    : null;
  return (
    <FieldShell label={label} required={required} error={error} testID={testID}>
      <Trigger
        testID={testID}
        label={label}
        text={text}
        placeholder={placeholder ?? t("datePicker.rangePlaceholder")}
        error={!!error}
        icon="calendar-range"
        onPress={show}
      />
      <PickerSheet
        visible={open}
        title={label}
        testID={testID}
        onClose={() => setOpen(false)}
        footer={
          <>
            <SheetAction
              testID={testID ? `${testID}-cancel` : undefined}
              label={t("common.cancel")}
              onPress={() => setOpen(false)}
            />
            <SheetAction
              primary
              disabled={!draft.from}
              testID={testID ? `${testID}-apply` : undefined}
              label={t("datePicker.apply")}
              onPress={() => {
                if (!draft.from) return;
                haptic("success");
                onChange({ from: draft.from, to: draft.to || draft.from });
                setOpen(false);
              }}
            />
          </>
        }
      >
        <View style={styles.rangeSummary}>
          <RangeEnd
            label={t("datePicker.from")}
            value={draft.from}
            active={!draft.from || !!draft.to}
          />
          <AppIcon
            name={directionalIcon("arrow-right", isRTL)}
            size={18}
            color={colors.inkSubtle}
          />
          <RangeEnd
            label={t("datePicker.to")}
            value={draft.to}
            active={!!draft.from && !draft.to}
          />
        </View>
        <Text style={styles.sheetHint}>
          {!draft.from || draft.to ? t("datePicker.pickStart") : t("datePicker.pickEnd")}
        </Text>
        <Calendar
          key={open ? "open" : "closed"}
          initialMonth={draft.from || from}
          min={min}
          max={max}
          testID={testID}
          dayState={(iso) => rangeDayState(iso, draft)}
          onPick={(iso) => {
            haptic("light");
            setDraft((current) => nextRangeSelection(current, iso));
          }}
        />
      </PickerSheet>
    </FieldShell>
  );
}

export interface DateTimeFieldProps {
  label: string;
  /** An ISO instant (any `Date`-parseable string), or "" when not set. Emits an ISO instant. */
  value: string;
  onChange: (value: string) => void;
  /** Time used when a day is first picked (e.g. 09:00 for a start, 23:59 for an end). */
  defaultTime?: { hour: number; minute: number };
  minDay?: string;
  maxDay?: string;
  placeholder?: string;
  required?: boolean;
  clearable?: boolean;
  error?: string | null;
  hint?: string;
  testID?: string;
}

const MINUTE_STEP = 5;

/** A day plus a time of day (sale and promotion windows, attendance entries). */
export function DateTimeField({
  label,
  value,
  onChange,
  defaultTime = { hour: 9, minute: 0 },
  minDay,
  maxDay,
  placeholder,
  required,
  clearable,
  error,
  hint,
  testID,
}: DateTimeFieldProps) {
  const { t } = useI18n();
  const { styles } = useStyles();
  const [open, setOpen] = useState(false);
  const current = parseDateTime(value);
  const [day, setDay] = useState("");
  const [hour, setHour] = useState(defaultTime.hour);
  const [minute, setMinute] = useState(defaultTime.minute);
  const show = () => {
    setDay(current?.day ?? "");
    setHour(current?.hour ?? defaultTime.hour);
    setMinute(current?.minute ?? defaultTime.minute);
    setOpen(true);
  };
  const quickTimes = [
    { label: t("datePicker.startOfDay"), hour: 0, minute: 0 },
    { label: "09:00", hour: 9, minute: 0 },
    { label: "12:00", hour: 12, minute: 0 },
    { label: "18:00", hour: 18, minute: 0 },
    { label: t("datePicker.endOfDay"), hour: 23, minute: 59 },
  ];
  return (
    <FieldShell label={label} required={required} error={error} testID={testID} hint={hint}>
      <Trigger
        testID={testID}
        label={label}
        text={current ? formatDateTime(value) : null}
        placeholder={placeholder ?? t("datePicker.dateTimePlaceholder")}
        error={!!error}
        icon="calendar-clock"
        onPress={show}
      />
      <PickerSheet
        visible={open}
        title={label}
        testID={testID}
        onClose={() => setOpen(false)}
        footer={
          <>
            {clearable && value ? (
              <SheetAction
                testID={testID ? `${testID}-clear` : undefined}
                label={t("datePicker.clear")}
                onPress={() => {
                  onChange("");
                  setOpen(false);
                }}
              />
            ) : (
              <SheetAction
                testID={testID ? `${testID}-cancel` : undefined}
                label={t("common.cancel")}
                onPress={() => setOpen(false)}
              />
            )}
            <SheetAction
              primary
              disabled={!day}
              testID={testID ? `${testID}-apply` : undefined}
              label={t("datePicker.apply")}
              onPress={() => {
                if (!day) return;
                haptic("success");
                onChange(toIsoDateTime({ day, hour, minute }));
                setOpen(false);
              }}
            />
          </>
        }
      >
        <Calendar
          key={open ? "open" : "closed"}
          initialMonth={day || current?.day || ""}
          min={minDay}
          max={maxDay}
          testID={testID}
          dayState={(iso) => (iso === day ? "single" : "none")}
          onPick={(iso) => {
            haptic("light");
            setDay(iso);
          }}
        />
        <View style={styles.timeBlock}>
          <Text style={styles.timeTitle}>{t("datePicker.time")}</Text>
          {/* Clock times read left-to-right in Arabic too (inline: StyleSheet rejects `direction`). */}
          <View style={[styles.timeRow, { direction: "ltr" }]}>
            <Stepper
              label={t("datePicker.hour")}
              value={hour}
              testID={testID ? `${testID}-hour` : undefined}
              onStep={(delta) => setHour((h) => wrap(h + delta, 24))}
            />
            <Text style={styles.timeColon}>:</Text>
            <Stepper
              label={t("datePicker.minute")}
              value={minute}
              testID={testID ? `${testID}-minute` : undefined}
              onStep={(delta) =>
                setMinute((m) =>
                  wrap(
                    delta > 0
                      ? Math.floor(m / MINUTE_STEP) * MINUTE_STEP + MINUTE_STEP
                      : Math.ceil(m / MINUTE_STEP) * MINUTE_STEP - MINUTE_STEP,
                    60,
                  ),
                )
              }
            />
          </View>
          <View style={styles.quickTimes}>
            {quickTimes.map((option) => {
              const active = option.hour === hour && option.minute === minute;
              return (
                <Pressable
                  key={option.label}
                  testID={
                    testID ? `${testID}-time-${pad(option.hour)}-${pad(option.minute)}` : undefined
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setHour(option.hour);
                    setMinute(option.minute);
                  }}
                  style={({ pressed }) => [
                    styles.quickTime,
                    active && styles.quickTimeOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.quickTimeText, active && styles.quickTimeTextOn]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </PickerSheet>
    </FieldShell>
  );
}

// ─── Building blocks ─────────────────────────────────────────────────────────────────────────────

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function FieldShell({
  label,
  required,
  error,
  hint,
  testID,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  testID?: string;
  children: ReactNode;
}) {
  const { styles } = useStyles();
  const { dir } = useI18n();
  return (
    <View style={[styles.field, { direction: dir }]}>
      <FieldLabel label={label} required={required} />
      {children}
      {error ? (
        <FieldError message={error} testID={testID ? `${testID}-error` : undefined} />
      ) : hint ? (
        <Text style={styles.fieldHint}>{hint}</Text>
      ) : null}
    </View>
  );
}

function Trigger({
  testID,
  label,
  text,
  placeholder,
  error,
  icon = "calendar-month-outline",
  onPress,
}: {
  testID?: string;
  label: string;
  text: string | null;
  placeholder: string;
  error: boolean;
  icon?: "calendar-month-outline" | "calendar-range" | "calendar-clock";
  onPress: () => void;
}) {
  const { styles, colors } = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={text ?? placeholder}
      onPress={onPress}
      style={({ pressed }) => [
        styles.trigger,
        error && styles.triggerError,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.triggerIcon}>
        <AppIcon name={icon} size={19} color={colors.brand} />
      </View>
      <Text numberOfLines={1} style={[styles.triggerText, !text && styles.triggerPlaceholder]}>
        {text ?? placeholder}
      </Text>
      <AppIcon name="chevron-down" size={20} color={colors.inkSubtle} />
    </Pressable>
  );
}

function PickerSheet({
  visible,
  title,
  testID,
  onClose,
  footer,
  children,
}: {
  visible: boolean;
  title: string;
  testID?: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const { styles, colors } = useStyles();
  const { t, dir } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} accessibilityLabel={t("common.close")} onPress={onClose}>
        {/* Inner presses are swallowed so tapping the sheet never dismisses it. */}
        <Pressable
          testID={testID ? `${testID}-sheet` : undefined}
          style={[styles.sheet, { direction: dir }]}
          onPress={() => {}}
        >
          <View style={styles.grabber} />
          <View style={styles.sheetHeader}>
            <Text numberOfLines={1} style={styles.sheetTitle}>
              {title}
            </Text>
            <Pressable
              testID={testID ? `${testID}-close` : undefined}
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.sheetClose, pressed && styles.pressed]}
            >
              <AppIcon name="close" size={22} color={colors.inkMuted} />
            </Pressable>
          </View>
          <ScrollView
            style={styles.sheetBody}
            contentContainerStyle={styles.sheetBodyContent}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          <View style={styles.sheetFooter}>{footer}</View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SheetAction({
  label,
  onPress,
  primary,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const { styles } = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        primary && styles.actionPrimary,
        disabled && styles.actionDisabled,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.actionText, primary && styles.actionTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

function RangeEnd({ label, value, active }: { label: string; value: string; active: boolean }) {
  const { styles } = useStyles();
  return (
    <View style={[styles.rangeEnd, active && styles.rangeEndActive]}>
      <Text style={styles.rangeEndLabel}>{label}</Text>
      <Text numberOfLines={1} style={[styles.rangeEndValue, !value && styles.rangeEndEmpty]}>
        {value ? formatDate(value) : "—"}
      </Text>
    </View>
  );
}

function Stepper({
  label,
  value,
  onStep,
  testID,
}: {
  label: string;
  value: number;
  onStep: (delta: number) => void;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  return (
    <View style={styles.stepper} accessibilityLabel={label}>
      <Pressable
        testID={testID ? `${testID}-down` : undefined}
        accessibilityRole="button"
        accessibilityLabel={`${label} −`}
        onPress={() => onStep(-1)}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
      >
        <AppIcon name="minus" size={18} color={colors.ink} />
      </Pressable>
      <Text testID={testID ? `${testID}-value` : undefined} style={styles.stepperValue}>
        {pad(value)}
      </Text>
      <Pressable
        testID={testID ? `${testID}-up` : undefined}
        accessibilityRole="button"
        accessibilityLabel={`${label} +`}
        onPress={() => onStep(1)}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
      >
        <AppIcon name="plus" size={18} color={colors.ink} />
      </Pressable>
    </View>
  );
}

type DayState = "none" | "single" | "start" | "end" | "middle";

function rangeDayState(iso: string, range: DayRange): DayState {
  if (!range.from) return "none";
  if (!range.to) return iso === range.from ? "single" : "none";
  if (range.from === range.to) return iso === range.from ? "single" : "none";
  if (iso === range.from) return "start";
  if (iso === range.to) return "end";
  return iso > range.from && iso < range.to ? "middle" : "none";
}

/** A month grid with month/year navigation. Pure presentation: selection lives with the caller. */
function Calendar({
  initialMonth,
  min,
  max,
  dayState,
  onPick,
  testID,
}: {
  initialMonth: string;
  min?: string;
  max?: string;
  dayState: (iso: string) => DayState;
  onPick: (iso: string) => void;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { locale, isRTL, t } = useI18n();
  const tag = localeTag(locale);
  const today = todayIsoDay();
  const [month, setMonth] = useState(() =>
    startOfMonth(parseIsoDay(initialMonth) ?? parseIsoDay(max ?? "") ?? new Date()),
  );
  const [choosingMonth, setChoosingMonth] = useState(false);
  const weekStart = useMemo(() => firstWeekday(tag), [tag]);
  const weeks = useMemo(() => monthWeeks(month, weekStart), [month, weekStart]);
  const monthLabel = useMemo(
    () => new Intl.DateTimeFormat(tag, { month: "long", year: "numeric" }).format(month),
    [tag, month],
  );
  const weekdayLabels = useMemo(() => {
    const format = new Intl.DateTimeFormat(tag, { weekday: "narrow" });
    const sunday = new Date(2023, 0, 1); // 1 Jan 2023 was a Sunday.
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(sunday);
      day.setDate(sunday.getDate() + ((weekStart + index) % 7));
      return format.format(day);
    });
  }, [tag, weekStart]);
  const monthNames = useMemo(() => {
    const format = new Intl.DateTimeFormat(tag, { month: "short" });
    return Array.from({ length: 12 }, (_, index) => format.format(new Date(2023, index, 1)));
  }, [tag]);

  const navButton = (direction: -1 | 1) => (
    <Pressable
      testID={testID ? `${testID}-${direction < 0 ? "prev" : "next"}` : undefined}
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? t("datePicker.prevMonth") : t("datePicker.nextMonth")}
      hitSlop={6}
      onPress={() => setMonth((current) => addMonths(current, direction))}
      style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
    >
      <AppIcon
        name={directionalIcon(direction < 0 ? "chevron-left" : "chevron-right", isRTL)}
        size={22}
        color={colors.ink}
      />
    </Pressable>
  );

  return (
    <View style={styles.calendar}>
      <View style={styles.calendarHeader}>
        {choosingMonth ? <View style={styles.navButton} /> : navButton(-1)}
        <Pressable
          testID={testID ? `${testID}-month-label` : undefined}
          accessibilityRole="button"
          accessibilityLabel={t("datePicker.chooseMonth")}
          accessibilityHint={monthLabel}
          onPress={() => setChoosingMonth((value) => !value)}
          style={({ pressed }) => [styles.monthLabel, pressed && styles.pressed]}
        >
          <Text style={styles.monthLabelText}>{monthLabel}</Text>
          <AppIcon
            name={choosingMonth ? "chevron-up" : "chevron-down"}
            size={18}
            color={colors.brand}
          />
        </Pressable>
        {choosingMonth ? <View style={styles.navButton} /> : navButton(1)}
      </View>

      {choosingMonth ? (
        <View style={styles.monthChooser}>
          <View style={styles.yearRow}>
            <Pressable
              testID={testID ? `${testID}-year-prev` : undefined}
              accessibilityRole="button"
              accessibilityLabel={t("datePicker.prevYear")}
              onPress={() => setMonth((current) => addMonths(current, -12))}
              style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
            >
              <AppIcon name={directionalIcon("chevron-left", isRTL)} size={22} color={colors.ink} />
            </Pressable>
            <Text testID={testID ? `${testID}-year` : undefined} style={styles.yearText}>
              {month.getFullYear()}
            </Text>
            <Pressable
              testID={testID ? `${testID}-year-next` : undefined}
              accessibilityRole="button"
              accessibilityLabel={t("datePicker.nextYear")}
              onPress={() => setMonth((current) => addMonths(current, 12))}
              style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
            >
              <AppIcon
                name={directionalIcon("chevron-right", isRTL)}
                size={22}
                color={colors.ink}
              />
            </Pressable>
          </View>
          <View style={styles.monthGrid}>
            {monthNames.map((name, index) => {
              const active = index === month.getMonth();
              return (
                <Pressable
                  key={name}
                  testID={testID ? `${testID}-month-${index}` : undefined}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setMonth(new Date(month.getFullYear(), index, 1));
                    setChoosingMonth(false);
                  }}
                  style={({ pressed }) => [
                    styles.monthCell,
                    active && styles.monthCellOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.monthCellText, active && styles.monthCellTextOn]}>
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : (
        <View>
          <View style={styles.weekRow}>
            {weekdayLabels.map((label, index) => (
              <Text key={index} style={styles.weekday}>
                {label}
              </Text>
            ))}
          </View>
          {weeks.map((week) => (
            <View key={toIsoDay(week[0] as Date)} style={styles.weekRow}>
              {week.map((date) => {
                const iso = toIsoDay(date);
                const state = dayState(iso);
                const disabled = isOutsideBounds(iso, min, max);
                const outside = date.getMonth() !== month.getMonth();
                const filled = state === "single" || state === "start" || state === "end";
                // The soft band joins a range's ends; it is drawn on the side facing the middle.
                const bandStyle =
                  state === "middle"
                    ? styles.bandFull
                    : state === "start"
                      ? isRTL
                        ? styles.bandToLeft
                        : styles.bandToRight
                      : state === "end"
                        ? isRTL
                          ? styles.bandToRight
                          : styles.bandToLeft
                        : null;
                return (
                  <Pressable
                    key={iso}
                    testID={testID ? `${testID}-day-${iso}` : undefined}
                    accessibilityRole="button"
                    accessibilityLabel={formatDate(iso)}
                    accessibilityState={{ selected: state !== "none", disabled }}
                    disabled={disabled}
                    onPress={() => onPick(iso)}
                    style={({ pressed }) => [styles.dayCell, pressed && styles.pressed]}
                  >
                    {bandStyle ? <View style={[styles.band, bandStyle]} /> : null}
                    <View
                      style={[
                        styles.dayCircle,
                        iso === today && !filled && styles.dayToday,
                        filled && styles.dayFilled,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          outside && styles.dayOutside,
                          state === "middle" && styles.dayMiddleText,
                          filled && styles.dayFilledText,
                          disabled && styles.dayDisabled,
                        ]}
                      >
                        {date.getDate()}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const DAY_SIZE = 40;

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    field: { gap: spacing.sm },
    fieldHint: { color: colors.inkMuted, ...typography.caption },
    trigger: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      backgroundColor: colors.surfaceRaised,
    },
    triggerError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
    triggerIcon: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
      backgroundColor: colors.brandSoft,
    },
    triggerText: { flex: 1, minWidth: 0, color: colors.ink, ...typography.body, fontWeight: "600" },
    triggerPlaceholder: { color: colors.inkSubtle, fontWeight: "500" },
    overlay: {
      flex: 1,
      justifyContent: "flex-end",
      alignItems: "center",
      backgroundColor: "rgba(33, 28, 24, 0.45)",
    },
    sheet: {
      width: "100%",
      maxWidth: 480,
      maxHeight: "92%",
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xl,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.raised,
    },
    grabber: {
      alignSelf: "center",
      width: 40,
      height: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.borderStrong,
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
    sheetBody: { flexGrow: 0 },
    sheetBodyContent: { gap: spacing.md },
    sheetHint: { color: colors.inkMuted, ...typography.caption, textAlign: "center" },
    sheetFooter: { flexDirection: "row", gap: spacing.sm },
    action: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    actionPrimary: { backgroundColor: colors.brand, borderColor: colors.brand },
    actionDisabled: { opacity: 0.45 },
    actionText: { color: colors.ink, ...typography.label, fontWeight: "800" },
    actionTextPrimary: { color: colors.onBrand },
    rangeSummary: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    rangeEnd: {
      flex: 1,
      minWidth: 0,
      gap: 2,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    rangeEndActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    rangeEndLabel: {
      color: colors.inkMuted,
      ...typography.micro,
      fontWeight: "800",
      textTransform: "uppercase",
      letterSpacing: 0.8,
    },
    rangeEndValue: { color: colors.ink, ...typography.label, fontWeight: "800" },
    rangeEndEmpty: { color: colors.inkSubtle },
    calendar: { gap: spacing.sm },
    calendarHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    navButton: {
      width: layout.touchTarget,
      height: layout.touchTarget,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
    },
    monthLabel: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
    },
    monthLabelText: { color: colors.ink, ...typography.cardTitle, fontWeight: "800" },
    weekRow: { flexDirection: "row" },
    weekday: {
      flex: 1,
      textAlign: "center",
      paddingVertical: spacing.xs,
      color: colors.inkSubtle,
      ...typography.micro,
      fontWeight: "800",
    },
    dayCell: { flex: 1, height: DAY_SIZE + 4, alignItems: "center", justifyContent: "center" },
    band: {
      position: "absolute",
      top: 2,
      bottom: 2,
      backgroundColor: colors.brandSoft,
    },
    bandFull: { left: 0, right: 0 },
    bandToRight: { left: "50%", right: 0 },
    bandToLeft: { left: 0, right: "50%" },
    dayCircle: {
      width: DAY_SIZE,
      height: DAY_SIZE,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: DAY_SIZE / 2,
    },
    dayToday: { borderWidth: 1.5, borderColor: colors.brand },
    dayFilled: { backgroundColor: colors.brand },
    dayText: { color: colors.ink, ...typography.label, fontWeight: "700" },
    dayOutside: { color: colors.inkSubtle, fontWeight: "500" },
    dayMiddleText: { color: colors.brand },
    dayFilledText: { color: colors.onBrand, fontWeight: "800" },
    dayDisabled: { color: colors.inkSubtle, opacity: 0.35 },
    monthChooser: { gap: spacing.md, paddingBottom: spacing.sm },
    yearRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.lg,
    },
    yearText: { color: colors.ink, ...typography.sectionTitle, minWidth: 72, textAlign: "center" },
    monthGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    monthCell: {
      flexBasis: "30%",
      flexGrow: 1,
      minHeight: 46,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    monthCellOn: { backgroundColor: colors.brand, borderColor: colors.brand },
    monthCellText: { color: colors.ink, ...typography.label, fontWeight: "700" },
    monthCellTextOn: { color: colors.onBrand, fontWeight: "800" },
    timeBlock: {
      gap: spacing.sm,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.borderSoft,
    },
    timeTitle: { color: colors.ink, ...typography.label, fontWeight: "800" },
    timeRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
    },
    timeColon: { color: colors.ink, ...typography.sectionTitle },
    stepper: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      padding: 4,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    stepperButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceMuted,
    },
    stepperValue: {
      minWidth: 40,
      textAlign: "center",
      color: colors.ink,
      ...typography.sectionTitle,
      fontVariant: ["tabular-nums"],
    },
    quickTimes: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
    quickTime: {
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    quickTimeOn: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
    quickTimeText: { color: colors.inkMuted, ...typography.caption, fontWeight: "700" },
    quickTimeTextOn: { color: colors.brand, fontWeight: "800" },
    pressed: { opacity: 0.75 },
  });
  return { colors, styles };
});
