import { fireEvent, screen } from "@testing-library/react";

/**
 * Picks `iso` (YYYY-MM-DD) on an open themed calendar (src/ui/DatePicker) the way a person would:
 * open the month/year chooser, step to the year, choose the month, tap the day.
 */
export function pickCalendarDay(testID: string, iso: string): void {
  const [year, month] = iso.split("-").map(Number) as [number, number];
  fireEvent.click(screen.getByTestId(`${testID}-month-label`));
  let shown = Number(screen.getByTestId(`${testID}-year`).textContent);
  while (shown > year) {
    fireEvent.click(screen.getByTestId(`${testID}-year-prev`));
    shown -= 1;
  }
  while (shown < year) {
    fireEvent.click(screen.getByTestId(`${testID}-year-next`));
    shown += 1;
  }
  fireEvent.click(screen.getByTestId(`${testID}-month-${month - 1}`));
  fireEvent.click(screen.getByTestId(`${testID}-day-${iso}`));
}
