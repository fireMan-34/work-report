const assert = require("node:assert");
const { test } = require("node:test");

const { formatDateKey, resolvePeriod, resolveRequestedPeriod } = require("../src/domain/period");

function localDate(year, month, day, hour = 0, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function assertRange(period, startDate, endDate, endExclusiveDate) {
  assert.strictEqual(period.startDate, startDate);
  assert.strictEqual(period.endDate, endDate);
  assert.strictEqual(formatDateKey(period.endExclusive), endExclusiveDate);
  assert.strictEqual(period.start.getHours(), 0);
  assert.strictEqual(period.start.getMinutes(), 0);
  assert.strictEqual(period.endExclusive.getHours(), 0);
  assert.strictEqual(period.endExclusive.getMinutes(), 0);
}

test("today 与 yesterday 在固定时钟下按本地零点归一化", () => {
  const now = localDate(2026, 12, 1, 0, 10);
  const today = resolvePeriod("today", { now });
  assertRange(today, "2026-12-01", "2026-12-01", "2026-12-02");

  const yesterday = resolvePeriod("yesterday", { now });
  assertRange(yesterday, "2026-11-30", "2026-11-30", "2026-12-01");
});

test("week 以周一为起点：周日 23:59 仍归入本周", () => {
  const sunday = localDate(2026, 12, 20, 23, 59);
  const period = resolvePeriod("week", { now: sunday });
  assertRange(period, "2026-12-14", "2026-12-20", "2026-12-21");
  assert.strictEqual(period.start.getDay(), 1);
  assert.strictEqual(period.days, 7);
  assert.strictEqual(period.title, "2026-12-14 ~ 2026-12-20 工作周报");

  // 同一时刻往后一分钟进入周一，区间整体后移一周
  const monday = localDate(2026, 12, 21, 0, 0);
  assert.strictEqual(resolvePeriod("week", { now: monday }).startDate, "2026-12-21");
});

test("week 跨年与跨月边界", () => {
  const period = resolvePeriod("week", { now: localDate(2026, 12, 31, 8, 0) });
  assertRange(period, "2026-12-28", "2027-01-03", "2027-01-04");
  assert.strictEqual(period.title, "2026-12-28 ~ 2027-01-03 工作周报");

  const crossMonth = resolvePeriod("week", { now: localDate(2026, 1, 1, 9, 0) });
  assertRange(crossMonth, "2025-12-29", "2026-01-04", "2026-01-05");
});

test("month 覆盖整月且跨年", () => {
  const period = resolvePeriod("month", { now: localDate(2026, 12, 17, 15, 0) });
  assertRange(period, "2026-12-01", "2026-12-31", "2027-01-01");
  assert.strictEqual(period.title, "2026-12-01 ~ 2026-12-31 工作月报");
});

test("闰日区间与非法日期严格校验", () => {
  const leap = resolvePeriod("2024-02-28..2024-03-01");
  assertRange(leap, "2024-02-28", "2024-03-01", "2024-03-02");
  assert.strictEqual(leap.days, 3);

  const leapDay = resolvePeriod("2024-02-29");
  assert.strictEqual(leapDay.days, 1);
  assert.strictEqual(leapDay.title, "2024-02-29 工作日报");

  for (const input of ["2026-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-W53"]) {
    assert.throws(() => resolvePeriod(input), /无效日期/, input);
  }
});

test("结束日期早于起始日期与残缺区间直接报错", () => {
  assert.throws(() => resolvePeriod("2026-12-31..2026-12-01"), /结束日期早于起始日期/);
  assert.throws(() => resolvePeriod("2026-12-01.."), /无效日期区间/);
  assert.throws(() => resolvePeriod("..2026-12-01"), /无效日期区间/);
  assert.throws(() => resolvePeriod("2026-12-01..2026-12-02..2026-12-03"), /无效日期区间/);
});

test("位置参数与 --since/--until 互斥", () => {
  assert.throws(
    () => resolveRequestedPeriod("week", { since: "2026-12-01" }),
    /不能同时使用/,
  );
  assert.throws(
    () => resolveRequestedPeriod("week", { until: "2026-12-01" }),
    /不能同时使用/,
  );
});

test("--since/--until 单独出现时补齐另一端", () => {
  const now = localDate(2026, 12, 17, 10, 0);

  const sinceOnly = resolveRequestedPeriod(undefined, { since: "2026-12-15" }, { now });
  assertRange(sinceOnly, "2026-12-15", "2026-12-17", "2026-12-18");

  const untilOnly = resolveRequestedPeriod(undefined, { until: "2026-12-15" }, { now });
  assertRange(untilOnly, "2026-12-15", "2026-12-15", "2026-12-16");

  const both = resolveRequestedPeriod(undefined, { since: "2026-11-30", until: "2026-12-02" }, { now });
  assertRange(both, "2026-11-30", "2026-12-02", "2026-12-03");
});
