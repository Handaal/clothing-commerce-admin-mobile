import type { ActivityItem, ActivityReportResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { classifyCommerceError } from "../commerce/errors";
import { OPERATING_CURRENCY } from "../commerce/currency";
import { useI18n } from "../i18n";
import { formatDateTime } from "../i18n/format-date";
import { formatMoneyMinor } from "../products/display";
import { Body, FilterChips, PrimaryButton } from "../ui/components";
import { useToast } from "../ui/Toast";
import { useAsync } from "../ui/useAsync";
import type { ReportingAdapter } from "./adapter";
import { describeActivity } from "./describe-activity";
import type { ReportDateRange } from "./model";
import {
  DateRangeControls,
  ReportAsyncState,
  ReportingUnavailable,
  ReportPageFrame,
  ReportRow,
} from "./ReportingCommon";

interface Props {
  adapter: ReportingAdapter | null;
  canRead: boolean;
  onBack: () => void;
}

/** What happened to the shop's money, stock, prices and people (SDK 0.79). Nobody can clear it on a device. */
export function ActivityScreen({ adapter, canRead, onBack }: Props) {
  const { t } = useI18n();
  if (!canRead || !adapter)
    return <ReportingUnavailable title={t("activity.title")} canRead={canRead} onBack={onBack} />;
  return <ActivityContent adapter={adapter} onBack={onBack} />;
}

function ActivityContent({ adapter, onBack }: { adapter: ReportingAdapter; onBack: () => void }) {
  const { t } = useI18n();
  const [range, setRange] = useState<ReportDateRange>({ preset: "7-days" });
  const [view, setView] = useState<"attention" | "all">("attention");
  const load = useCallback(
    () => adapter.getActivity({ range, attention: view === "attention" }),
    [adapter, range, view],
  );
  const { state, reload } = useAsync<ActivityReportResponse>(load, { live: true });
  return (
    <ReportPageFrame title={t("activity.title")} onBack={onBack}>
      <Body>{t("activity.hint")}</Body>
      <DateRangeControls value={range} onChange={setRange} />
      <FilterChips<"attention" | "all">
        options={[
          { value: "attention", label: t("act.attention") },
          { value: "all", label: t("act.everything") },
        ]}
        selected={view}
        onSelect={setView}
        testIDPrefix="activity-view"
      />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) => data.items.length === 0}
        emptyMessage={t("act.none")}
      >
        {(data) => (
          <ActivityList
            key={`${view}-${data.items[0]?.id ?? ""}-${data.totalCount}`}
            first={data}
            loadMore={(cursor) =>
              adapter.getActivity({ range, attention: view === "attention", cursor })
            }
          />
        )}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

function ActivityList({
  first,
  loadMore,
}: {
  first: ActivityReportResponse;
  loadMore: (cursor: string) => Promise<ActivityReportResponse>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [items, setItems] = useState<readonly ActivityItem[]>(first.items);
  const [cursor, setCursor] = useState(first.pageInfo.nextCursor);
  const [busy, setBusy] = useState(false);
  const more = async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await loadMore(cursor);
      setItems((current) => [...current, ...page.items]);
      setCursor(page.pageInfo.nextCursor);
    } catch (error) {
      toast.error(classifyCommerceError(error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }} testID="activity-list">
      {items.map((item) => {
        const { title, detail } = describeActivity(item, t, (minor) =>
          formatMoneyMinor(minor, item.currency ?? OPERATING_CURRENCY),
        );
        return (
          <ReportRow
            key={item.id}
            testID={`activity-${item.kind}`}
            eyebrow={item.attention ? t("act.look") : undefined}
            title={title}
            meta={[detail, item.actorName, formatDateTime(item.at)]}
          />
        );
      })}
      {cursor ? (
        <PrimaryButton
          label={t("activity.more")}
          variant="secondary"
          testID="activity-more"
          disabled={busy}
          onPress={() => void more()}
        />
      ) : null}
    </View>
  );
}
