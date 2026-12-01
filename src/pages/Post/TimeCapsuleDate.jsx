/* Scroll-wheel date picker for TIME CAPSULED delivery.

   Three snap-scrolling columns (day / month / year). The centred row is the
   selection; scrolling updates the parent immediately, so the wax seal on the
   envelope can follow along. Nothing here is persisted yet. */

import { useEffect, useMemo, useRef } from "react";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/* Matches .time-capsule__item's height in Post.css. */
const ITEM_HEIGHT = 36;

function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

function Wheel({ label, values, value, onChange, render }) {
  const trackRef = useRef(null);
  const index = Math.max(0, values.indexOf(value));
  /* Set by a scroll gesture so the effect below does not scroll the wheel
     back while the user is still flinging it. */
  const scrolledIndexRef = useRef(null);

  useEffect(() => {
    const node = trackRef.current;

    if (!node) return;
    if (scrolledIndexRef.current === index) return;

    node.scrollTop = index * ITEM_HEIGHT;
  }, [index]);

  function handleScroll(event) {
    const node = event.currentTarget;
    const nextIndex = Math.min(
      values.length - 1,
      Math.max(0, Math.round(node.scrollTop / ITEM_HEIGHT)),
    );

    scrolledIndexRef.current = nextIndex;

    if (values[nextIndex] !== value) {
      onChange(values[nextIndex]);
    }
  }

  return (
    <div className="time-capsule__wheel" role="group" aria-label={label}>
      <span className="time-capsule__band" aria-hidden="true" />

      <div
        className="time-capsule__track"
        ref={trackRef}
        onScroll={handleScroll}
        tabIndex={0}
        role="listbox"
        aria-label={label}
      >
        {values.map((item) => (
          <div
            key={item}
            className={`time-capsule__item${
              item === value ? " time-capsule__item--active" : ""
            }`}
            role="option"
            aria-selected={item === value}
          >
            {render ? render(item) : item}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TimeCapsuleDate({ value, onChange, onSet }) {
  const { day, month, year } = value;

  const years = useMemo(() => {
    const first = new Date().getFullYear();
    return Array.from({ length: 31 }, (_, offset) => first + offset);
  }, []);

  const days = useMemo(
    () =>
      Array.from({ length: daysInMonth(year, month) }, (_, index) => index + 1),
    [year, month],
  );

  /* A new month or year can shorten the month, so the day is clamped before
     the parent receives it. */
  function updateDate(patch) {
    const next = { day, month, year, ...patch };
    const limit = daysInMonth(next.year, next.month);

    onChange({ ...next, day: Math.min(next.day, limit) });
  }

  return (
    <div
      className="time-capsule"
      role="group"
      aria-label="Date to open the time capsule"
    >
      <div className="time-capsule__wheels">
        <Wheel
          label="Day"
          values={days}
          value={day}
          onChange={(nextDay) => updateDate({ day: nextDay })}
        />
        <Wheel
          label="Month"
          values={MONTHS.map((_, index) => index)}
          value={month}
          onChange={(nextMonth) => updateDate({ month: nextMonth })}
          render={(index) => MONTHS[index]}
        />
        <Wheel
          label="Year"
          values={years}
          value={year}
          onChange={(nextYear) => updateDate({ year: nextYear })}
        />
      </div>

      <button type="button" className="time-capsule__set" onClick={onSet}>
        set
      </button>
    </div>
  );
}
