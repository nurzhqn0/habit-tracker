import { defineStore } from "pinia";
import { NO, UNKNOWN, YES_AUTO, type EntryChange, type Habit, type HabitForm, type HabitOverviewItem } from "~~/shared/types/habits";
import { shiftDateKey } from "~/composables/useDates";
import { nextToggleValue } from "~/composables/nextToggle";
import { apiFetch } from "~/services/api/client";

export type SortMode = "manual" | "name" | "color" | "score" | "status";

interface CachedStats {
  habit: Habit;
  heatmap: { entries: Record<string, number> };
}

export type HabitItem = HabitOverviewItem & { hasFullHistory?: boolean };

const OVERVIEW = "habits/overview";

interface Burst {
  days: Map<string, { shown: number; before: number; stored?: number; last: Promise<unknown> }>;
  edits: number;
  waiting: number;
  answer?: EntryChange;
}

const bursts = new Map<string, Burst>();

/** Carries the session, so nothing left by one sign-in reaches the next. */
const habitKey = (habitId: number) => `habit/${useCacheStore().session()}/${habitId}`;

export function keepShown(habitId: number, entries: Record<string, number>) {
  for (const [date, { shown }] of bursts.get(habitKey(habitId))?.days ?? []) entries[date] = shown;
}

const queued = new Set<() => Promise<unknown>>();

export function sendQueued() {
  for (const send of queued) send().catch(() => {});
}

if (import.meta.client) {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendQueued();
  });
}

async function readHabit(habitId: number) {
  const { overview, history } = await apiFetch<{
    overview: { score_today: number; streak: number };
    history: { entries: Record<string, number> };
  }>(`/habits/${habitId}/stats/all`);
  return { score: overview.score_today, streak: overview.streak, entries: history.entries };
}

/** The last answer of a burst, plus the days it may have been computed too early to include. */
function fromAnswers({ answer, days }: Burst) {
  if (!answer) return null;
  const entries = { ...answer.entries };
  for (const [date, { stored }] of days) {
    const filledIn = entries[date] === YES_AUTO && stored !== undefined && stored <= NO;
    if (stored !== undefined && !filledIn) entries[date] = stored;
  }
  return { ...answer, entries };
}

/** Keeps a cached habit detail page in step with an edit made on the grid. */
function editStats(habitId: number, edit: (stats: CachedStats) => void) {
  const cache = useCacheStore();
  const key = `stats:/habits/${habitId}`;
  const stats = cache.get<CachedStats>(key);
  if (!stats) return;
  edit(stats);
  cache.touch(key);
}

export const useHabitsStore = defineStore("habits", {
  state: () => ({
    items: [] as HabitItem[],
    loading: true,
    from: "",
    to: "",
    sort: "manual" as SortMode,
  }),
  actions: {
    async loadOverview(from: string, to: string) {
      this.from = from;
      this.to = to;
      this.loading = this.items.length === 0;
      const cache = useCacheStore();
      const session = cache.session();
      try {
        let outcome;
        do {
          ({ outcome } = await cache.fetchInto(
            OVERVIEW,
            () => apiFetch<HabitItem[]>("/habits/overview", { query: { from, to, sort: this.sort } }),
            (items) => {
              this.items = items;
              this.items.forEach((item) => keepShown(item.habit.id, item.entries));
              this.loading = false;
            },
          ));
        } while (outcome === "edited");
      } catch (error) {
        if (this.from !== from || this.to !== to || cache.session() !== session) return;
        this.loading = false;
        throw error;
      }
    },

    async loadHistory(habitId: number) {
      const cache = useCacheStore();
      const missing = () => this.items.find((i) => i.habit.id === habitId && !i.hasFullHistory);
      while (missing()) {
        const unchanged = cache.mark(habitKey(habitId));
        const { from } = this;
        const older = await apiFetch<{ date: string; value: number }[]>(`/habits/${habitId}/entries`, {
          query: { from: "0001-01-01", to: shiftDateKey(from, -1) },
        });
        const item = missing();
        if (!item || !unchanged() || this.from !== from) continue;
        item.entries = { ...Object.fromEntries(older.map((e) => [e.date, e.value])), ...item.entries };
        item.hasFullHistory = true;
      }
    },

    async reload() {
      if (this.from && this.to) await this.loadOverview(this.from, this.to);
    },

    _applyChange(habitId: number, change: Omit<EntryChange, "value">) {
      const cache = useCacheStore();
      const item = this.items.find((i) => i.habit.id === habitId);
      if (item) {
        item.score = change.score;
        item.streak = change.streak;
        item.entries = { ...change.entries };
        item.hasFullHistory = true;
      }
      cache.touch(OVERVIEW);
      cache.touch(habitKey(habitId));
      editStats(habitId, (stats) => (stats.heatmap.entries = change.entries));
    },

    _showBurst(habitId: number) {
      const item = this.items.find((i) => i.habit.id === habitId);
      if (item) keepShown(habitId, item.entries);
      editStats(habitId, (stats) => keepShown(habitId, stats.heatmap.entries));
    },

    isSaving(habitId: number) {
      return bursts.has(habitKey(habitId));
    },

    async _edit(
      habitId: number,
      date: string,
      current: number | undefined,
      next: (before: number) => number,
      send: () => Promise<EntryChange>,
    ) {
      const cache = useCacheStore();
      const session = cache.session();
      const key = habitKey(habitId);
      const burst: Burst = bursts.get(key) ?? { days: new Map(), edits: 0, waiting: 0 };
      bursts.set(key, burst);
      const before = current ?? this.items.find((i) => i.habit.id === habitId)?.entries[date] ?? UNKNOWN;
      const value = next(before);
      const day = burst.days.get(date) ?? { shown: value, before, last: Promise.resolve() };
      burst.days.set(date, day);
      day.shown = value;
      burst.edits++;
      burst.waiting++;
      this._showBurst(habitId);
      cache.touch(OVERVIEW);
      cache.touch(key);

      let request: Promise<EntryChange | null> | undefined;
      const sendOnce = () => (request ??= cache.session() === session ? send() : Promise.resolve(null));
      queued.add(sendOnce);
      const sent = day.last.then(() => {
        queued.delete(sendOnce);
        return sendOnce();
      });
      day.last = sent.catch(() => {});
      try {
        const answer = await sent;
        if (!answer) return;
        burst.answer = answer;
        day.stored = answer.value;
      } catch (error) {
        if (cache.session() === session) throw error;
      } finally {
        if (--burst.waiting === 0 && cache.session() === session) await this._settle(habitId, burst);
      }
    },

    async _settle(habitId: number, burst: Burst) {
      const cache = useCacheStore();
      const { edits } = burst;
      const current = () => bursts.get(habitKey(habitId)) === burst && burst.edits === edits;
      let change: Omit<EntryChange, "value"> | null = edits === 1 && burst.answer ? burst.answer : null;
      // Overlapping answers can miss each other's changes, and a failed save may still have landed.
      while (!change) {
        const unchanged = cache.mark(habitKey(habitId));
        const read = await readHabit(habitId).catch(() => null);
        if (!current()) return;
        if (!read) break;
        if (unchanged()) change = read;
      }
      change ??= fromAnswers(burst);
      if (!change) {
        for (const day of burst.days.values()) day.shown = day.before;
        this._showBurst(habitId);
        cache.touch(OVERVIEW);
      }
      bursts.delete(habitKey(habitId));
      if (change) this._applyChange(habitId, change);
    },

    async toggle(habitId: number, date: string, current?: number) {
      await this._edit(
        habitId,
        date,
        current,
        (before) => nextToggleValue(before, usePreferences().prefs.value),
        () =>
          apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}/toggle`, {
            method: "POST",
            keepalive: true,
          }),
      );
    },

    async setValue(habitId: number, date: string, value: number, notes?: string, current?: number) {
      await this._edit(habitId, date, current, () => value, () =>
        apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}`, {
          method: "PUT",
          body: { value, notes },
          keepalive: true,
        }),
      );
      const item = this.items.find((i) => i.habit.id === habitId);
      if (item && notes !== undefined) {
        if (notes) item.notes[date] = notes;
        else delete item.notes[date];
      }
    },

    async createHabit(form: HabitForm) {
      await apiFetch<Habit>("/habits", { method: "POST", body: form });
      await this.reload();
    },

    async updateHabit(habitId: number, form: Partial<HabitForm> & { clear_reminder?: boolean }) {
      const saved = await apiFetch<Habit>(`/habits/${habitId}`, { method: "PATCH", body: form });
      const item = this.items.find((i) => i.habit.id === habitId);
      if (item) Object.assign(item.habit, saved);
      useCacheStore().touch(habitKey(habitId));
      editStats(habitId, (stats) => Object.assign(stats.habit, saved));
      await this.reload();
      return saved;
    },

    async deleteHabit(habitId: number) {
      await apiFetch(`/habits/${habitId}`, { method: "DELETE" });
      this.items = this.items.filter((i) => i.habit.id !== habitId);
    },

    async reorder(orderedIds: number[]) {
      const order = new Map(orderedIds.map((id, index) => [id, index]));
      this.items.sort((a, b) => (order.get(a.habit.id) ?? 0) - (order.get(b.habit.id) ?? 0));
      await apiFetch("/habits/positions", { method: "PUT", body: { ordered_ids: orderedIds } });
    },
  },
});
