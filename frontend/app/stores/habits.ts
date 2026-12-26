import { defineStore } from "pinia";
import type { EntryChange, Habit, HabitForm, HabitOverviewItem } from "~~/shared/types/habits";
import { shiftDateKey } from "~/composables/useDates";
import { apiFetch } from "~/services/api/client";

export type SortMode = "manual" | "name" | "color" | "score" | "status";

interface CachedStats {
  habit: Habit;
  heatmap: { entries: Record<string, number> };
}

export type HabitItem = HabitOverviewItem & { hasFullHistory?: boolean };

const OVERVIEW = "habits/overview";

interface PendingDay {
  shown: number;
  lastServerValue: number | undefined;
  waiting: number;
}

interface EditQueue {
  session: number;
  last: Promise<unknown>;
  days: Map<string, PendingDay>;
}

const editQueues = new Map<number, EditQueue>();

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
      const session = cache.session();
      const older = await apiFetch<{ date: string; value: number }[]>(`/habits/${habitId}/entries`, {
        query: { from: "0001-01-01", to: shiftDateKey(this.from, -1) },
      });
      const item = this.items.find((i) => i.habit.id === habitId);
      if (!item || item.hasFullHistory || cache.session() !== session) return;
      item.entries = { ...Object.fromEntries(older.map((e) => [e.date, e.value])), ...item.entries };
      item.hasFullHistory = true;
    },

    async reload() {
      if (this.from && this.to) await this.loadOverview(this.from, this.to);
    },

    _applyChange(habitId: number, change: EntryChange) {
      const item = this.items.find((i) => i.habit.id === habitId);
      if (!item) return;
      const cache = useCacheStore();
      item.score = change.score;
      item.streak = change.streak;
      item.entries = { ...change.entries };
      const queue = editQueues.get(habitId);
      if (queue?.session === cache.session()) {
        for (const [date, { shown }] of queue.days) item.entries[date] = shown;
      }
      item.hasFullHistory = true;
      cache.touch(OVERVIEW);
      editStats(habitId, (stats) => (stats.heatmap.entries = change.entries));
    },

    async _edit(habitId: number, date: string, value: number, send: () => Promise<EntryChange>) {
      const cache = useCacheStore();
      const session = cache.session();
      let queue = editQueues.get(habitId);
      if (queue?.session !== session) {
        queue = { session, last: Promise.resolve(), days: new Map() };
        editQueues.set(habitId, queue);
      }
      const { days } = queue;
      const find = () => this.items.find((i) => i.habit.id === habitId);

      const entries = find()?.entries;
      const day = days.get(date) ?? { shown: value, lastServerValue: entries?.[date], waiting: 0 };
      days.set(date, day);
      day.shown = value;
      day.waiting++;
      if (entries) entries[date] = value;
      cache.touch(OVERVIEW);

      const sent = queue.last.then(() => (cache.session() === session ? send() : null));
      queue.last = sent.catch(() => {});
      let change: EntryChange | null;
      try {
        change = await sent;
      } catch (error) {
        if (cache.session() !== session) return;
        if (--day.waiting === 0) {
          days.delete(date);
          const item = find();
          if (item) {
            if (day.lastServerValue === undefined) delete item.entries[date];
            else item.entries[date] = day.lastServerValue;
          }
        }
        throw error;
      }
      if (!change || cache.session() !== session) return;
      day.lastServerValue = change.entries[date];
      if (--day.waiting === 0) days.delete(date);
      this._applyChange(habitId, change);
    },

    async toggle(habitId: number, date: string) {
      const item = this.items.find((i) => i.habit.id === habitId);
      const guess = item?.entries[date] === 2 ? 0 : 2;
      await this._edit(habitId, date, guess, () =>
        apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}/toggle`, { method: "POST" }),
      );
    },

    async setValue(habitId: number, date: string, value: number, notes?: string) {
      await this._edit(habitId, date, value, () =>
        apiFetch<EntryChange>(`/habits/${habitId}/entries/${date}`, {
          method: "PUT",
          body: { value, notes },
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
