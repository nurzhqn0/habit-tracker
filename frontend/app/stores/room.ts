import { defineStore } from "pinia";
import type {
  Room,
  RoomHabitWithLink,
  RoomMember,
  RoomSort,
} from "~~/shared/types/rooms";
import { UNKNOWN, type EntryChange } from "~~/shared/types/habits";
import type { RoomHabitForm, RoomSettingsForm } from "~/services/api/rooms";
import * as roomsApi from "~/services/api/rooms";
import { lastNDateKeys, todayKey } from "~/composables/useDates";
import { nextToggleValue } from "~/composables/nextToggle";

export const ROOMS_KEY = "rooms";
export const roomKey = (roomId: number) => `room/${roomId}`;
export const membersKey = (roomId: number) => `room/${roomId}/members`;
export const habitsKey = (roomId: number) => `room/${roomId}/habits`;

/** The room currently open at /app/rooms/:id, shared by the room page and its
 *  tab/modal components. Its data lives in the shared cache, one key per
 *  request, so reopening a room shows the last data while a quiet refetch runs
 *  and a newer fetch of one part never discards another part. */
export const useRoomStore = defineStore("room", {
  state: () => ({
    roomId: 0,
    seed: null as Room | null,
    loading: true,
    sort: "manual" as RoomSort,
    from: "",
    to: "",
  }),
  getters: {
    room(): Room | null {
      return useCacheStore().get<Room>(roomKey(this.roomId)) ?? this.seed;
    },
    habits(): RoomHabitWithLink[] {
      return useCacheStore().get<RoomHabitWithLink[]>(habitsKey(this.roomId)) ?? [];
    },
    members(): RoomMember[] {
      return useCacheStore().get<RoomMember[]>(membersKey(this.roomId)) ?? [];
    },
    isOwner(): boolean {
      return this.room?.owner_id === useAuthStore().user?.id;
    },
    myRole(): RoomMember["role"] | undefined {
      const userId = useAuthStore().user?.id;
      return this.members.find((m) => m.user_id === userId)?.role;
    },
    isAdmin(): boolean {
      return this.isOwner || this.myRole === "admin";
    },
    sortedHabits(): RoomHabitWithLink[] {
      const items = [...this.habits];
      switch (this.sort) {
        case "name":
          return items.sort((a, b) =>
            a.habit.name.localeCompare(b.habit.name, undefined, { sensitivity: "base" }),
          );
        case "color":
          return items.sort((a, b) => a.habit.color - b.habit.color);
        case "strength":
          return items.sort((a, b) => b.score - a.score);
        case "today": {
          const today = todayKey();
          return items.sort((a, b) => (b.entries[today] ?? -1) - (a.entries[today] ?? -1));
        }
        default:
          return items;
      }
    },
  },
  actions: {
    async load(roomId: number) {
      const view = useRoomViewStore();
      const cache = useCacheStore();
      const week = lastNDateKeys(7);
      this.roomId = roomId;
      this.from = week[week.length - 1]!;
      this.to = week[0]!;
      // Seed from the room card the user tapped so the title shows instantly.
      this.seed = view.viewedRoom?.id === roomId ? view.viewedRoom : null;
      const room = roomKey(roomId);
      const members = membersKey(roomId);
      const habits = habitsKey(roomId);
      this.loading = [room, members, habits].some((key) => cache.get(key) === undefined);
      const range = { from: this.from, to: this.to };
      try {
        await Promise.all([
          cache.revalidate(room, () => roomsApi.getRoom(roomId)),
          cache.revalidate(members, () => roomsApi.listMembers(roomId)),
          cache.revalidate(habits, () => roomsApi.listRoomHabits(roomId, range)),
        ]);
      } finally {
        if (this.roomId === roomId) this.loading = false;
      }
    },

    _touch(key: string) {
      useCacheStore().touch(key);
    },

    /** Fetches one cache key and stores it. Dropped if the user changed or a
     *  newer fetch of the key started; run again if an edit landed in between. */
    async _sync<T>(key: string, load: () => Promise<T>) {
      const cache = useCacheStore();
      const apply = (value: T) => {
        if (cache.get(key) !== undefined) cache.entries[key] = value;
      };
      let outcome;
      do {
        ({ outcome } = await cache.fetchInto(key, load, apply));
      } while (outcome === "edited");
    },

    async setRange(from: string, to: string) {
      const roomId = this.roomId;
      this.from = from;
      this.to = to;
      await this._sync(habitsKey(roomId), () => roomsApi.listRoomHabits(roomId, { from, to }));
    },

    async refresh() {
      const roomId = this.roomId;
      const range = { from: this.from, to: this.to };
      await Promise.all([
        this._sync(habitsKey(roomId), () => roomsApi.listRoomHabits(roomId, range)),
        this._sync(membersKey(roomId), () => roomsApi.listMembers(roomId)),
      ]);
    },

    _applyChange(roomHabitId: number, change: EntryChange) {
      const item = this.habits.find((i) => i.habit.id === roomHabitId);
      if (!item) return;
      item.score = change.score;
      item.streak = change.streak;
      const window: Record<string, number> = {};
      for (const [date, value] of Object.entries(change.entries)) {
        if (!this.from || !this.to || (date >= this.from && date <= this.to)) {
          window[date] = value;
        }
      }
      item.entries = window;
      this._touch(habitsKey(this.roomId));
    },

    async toggle(roomHabitId: number, date: string) {
      const { prefs, load } = usePreferences();
      if (!prefs.value) await load();
      const item = this.habits.find((i) => i.habit.id === roomHabitId);
      const previous = item?.entries[date];
      if (item) item.entries[date] = nextToggleValue(previous ?? UNKNOWN, prefs.value);
      this._touch(habitsKey(this.roomId));
      try {
        const change = await roomsApi.toggleRoomHabitEntry(this.roomId, roomHabitId, date);
        this._applyChange(roomHabitId, change);
      } catch (error) {
        if (item) {
          if (previous === undefined) delete item.entries[date];
          else item.entries[date] = previous;
          this._touch(habitsKey(this.roomId));
        }
        throw error;
      }
    },

    async setValue(roomHabitId: number, date: string, value: number, notes?: string) {
      const change = await roomsApi.setRoomHabitValue(this.roomId, roomHabitId, date, value, notes);
      this._applyChange(roomHabitId, change);
      const item = this.habits.find((i) => i.habit.id === roomHabitId);
      if (item && notes !== undefined) {
        if (notes) item.notes[date] = notes;
        else delete item.notes[date];
        this._touch(habitsKey(this.roomId));
      }
    },


    async saveHabit(form: RoomHabitForm, habitId: number | null) {
      if (habitId) {
        const { type, ...fields } = form;
        await roomsApi.updateRoomHabit(this.roomId, habitId, fields);
      } else {
        await roomsApi.createRoomHabit(this.roomId, form);
      }
      await this.refresh();
    },

    async deleteHabit(habitId: number) {
      await roomsApi.deleteRoomHabit(this.roomId, habitId);
      useCacheStore().set(habitsKey(this.roomId), this.habits.filter((i) => i.habit.id !== habitId));
      await this.refresh();
    },

    async reorder(orderedIds: number[]) {
      const roomId = this.roomId;
      const previous = this.habits;
      const byId = new Map(previous.map((item) => [item.habit.id, item]));
      useCacheStore().set(habitsKey(roomId), orderedIds.map((id) => byId.get(id)!));
      try {
        await roomsApi.reorderRoomHabits(roomId, orderedIds);
      } catch (error) {
        useCacheStore().set(habitsKey(roomId), previous);
        throw error;
      }
    },

    async link(roomHabitId: number, habitId: number | null) {
      await roomsApi.linkHabit(this.roomId, roomHabitId, habitId);
      await this.refresh();
    },

    async unlink(roomHabitId: number) {
      await roomsApi.unlinkHabit(this.roomId, roomHabitId);
      await this.refresh();
    },

    _forget(roomId: number) {
      const cache = useCacheStore();
      const list = cache.get<Room[]>(ROOMS_KEY);
      if (list) cache.set(ROOMS_KEY, list.filter((room) => room.id !== roomId));
      cache.evict(roomKey(roomId));
    },

    async removeMember(userId: number) {
      await roomsApi.removeMember(this.roomId, userId);
      // Leaving the room ourselves revokes access — skip the refetch.
      if (userId === useAuthStore().user?.id) {
        this._forget(this.roomId);
        return;
      }
      useCacheStore().set(membersKey(this.roomId), this.members.filter((m) => m.user_id !== userId));
      await this.refresh();
    },

    async setRole(userId: number, role: "admin" | "member") {
      await roomsApi.setMemberRole(this.roomId, userId, role);
      const member = this.members.find((m) => m.user_id === userId);
      if (member) member.role = role;
      this._touch(membersKey(this.roomId));
      await this.refresh();
    },

    async transferOwnership(userId: number) {
      await roomsApi.transferOwnership(this.roomId, userId);
      const roomId = this.roomId;
      await this._sync(roomKey(roomId), () => roomsApi.getRoom(roomId));
      await this.refresh();
    },

    async updateRoom(form: RoomSettingsForm) {
      const room = await roomsApi.updateRoom(this.roomId, form);
      useCacheStore().set(roomKey(this.roomId), room);
      const list = useCacheStore().get<Room[]>(ROOMS_KEY);
      const entry = list?.find((r) => r.id === room.id);
      if (entry) {
        Object.assign(entry, room);
        useCacheStore().touch(ROOMS_KEY);
      }
    },

    async rotateInvite() {
      const result = await roomsApi.rotateInvite(this.roomId);
      if (this.room) this.room.invite_code = result.invite_code;
      this._touch(roomKey(this.roomId));
      return result.invite_code;
    },

    async deleteRoom() {
      await roomsApi.deleteRoom(this.roomId);
      this._forget(this.roomId);
    },
  },
});
