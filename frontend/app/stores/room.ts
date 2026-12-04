import { defineStore } from "pinia";
import type {
  Room,
  RoomHabitWithLink,
  RoomMember,
  RoomSort,
} from "~~/shared/types/rooms";
import type { EntryChange } from "~~/shared/types/habits";
import type { RoomHabitForm, RoomSettingsForm } from "~/services/api/rooms";
import * as roomsApi from "~/services/api/rooms";
import { lastNDateKeys, todayKey } from "~/composables/useDates";

/** What the room page shows, cached per room under `roomKey(id)`. */
export interface RoomBundle {
  room: Room;
  habits: RoomHabitWithLink[];
  members: RoomMember[];
}

export const ROOMS_KEY = "rooms";
export const roomKey = (roomId: number) => `room/${roomId}`;

/** The room currently open at /app/rooms/:id, shared by the room page and its
 *  tab/modal components. Its data lives in the shared cache, so reopening a
 *  room shows the last data while a quiet refetch runs. */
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
    bundle(): RoomBundle | undefined {
      return useCacheStore().get<RoomBundle>(roomKey(this.roomId));
    },
    room(): Room | null {
      return this.bundle?.room ?? this.seed;
    },
    habits(): RoomHabitWithLink[] {
      return this.bundle?.habits ?? [];
    },
    members(): RoomMember[] {
      return this.bundle?.members ?? [];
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
      const week = lastNDateKeys(7);
      this.roomId = roomId;
      this.from = week[week.length - 1]!;
      this.to = week[0]!;
      // Seed from the room card the user tapped so the title shows instantly.
      this.seed = view.viewedRoom?.id === roomId ? view.viewedRoom : null;
      this.loading = !this.bundle;
      const range = { from: this.from, to: this.to };
      try {
        await useCacheStore().revalidate(roomKey(roomId), async () => {
          const [room, habits, members] = await Promise.all([
            roomsApi.getRoom(roomId),
            roomsApi.listRoomHabits(roomId, range),
            roomsApi.listMembers(roomId),
          ]);
          return { room, habits, members };
        });
      } finally {
        if (this.roomId === roomId) this.loading = false;
      }
    },

    _patch(roomId: number, patch: Partial<RoomBundle>) {
      const bundle = useCacheStore().get<RoomBundle>(roomKey(roomId));
      if (bundle) Object.assign(bundle, patch);
      this._touch(roomId);
    },

    _touch(roomId = this.roomId) {
      useCacheStore().touch(roomKey(roomId));
    },

    /** Fetches part of the bundle and merges it in. Dropped if the user changed
     *  or a newer fetch started; run again if an edit landed in between. */
    async _sync(roomId: number, load: () => Promise<Partial<RoomBundle>>) {
      const cache = useCacheStore();
      const apply = (patch: Partial<RoomBundle>) => {
        const bundle = cache.get<RoomBundle>(roomKey(roomId));
        if (bundle) Object.assign(bundle, patch);
      };
      let outcome;
      do {
        ({ outcome } = await cache.fetchInto(roomKey(roomId), load, apply));
      } while (outcome === "edited");
    },

    async setRange(from: string, to: string) {
      const roomId = this.roomId;
      this.from = from;
      this.to = to;
      await this._sync(roomId, async () => ({
        habits: await roomsApi.listRoomHabits(roomId, { from, to }),
      }));
    },

    async refresh() {
      const roomId = this.roomId;
      const range = { from: this.from, to: this.to };
      await this._sync(roomId, async () => {
        const [habits, members] = await Promise.all([
          roomsApi.listRoomHabits(roomId, range),
          roomsApi.listMembers(roomId),
        ]);
        return { habits, members };
      });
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
      this._touch();
    },

    async toggle(roomHabitId: number, date: string) {
      const item = this.habits.find((i) => i.habit.id === roomHabitId);
      const previous = item?.entries[date];
      if (item) item.entries[date] = previous === 2 ? 0 : 2; // optimistic guess
      this._touch();
      try {
        const change = await roomsApi.toggleRoomHabitEntry(this.roomId, roomHabitId, date);
        this._applyChange(roomHabitId, change);
      } catch (error) {
        if (item) {
          if (previous === undefined) delete item.entries[date];
          else item.entries[date] = previous;
          this._touch();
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
        this._touch();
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
      this._patch(this.roomId, { habits: this.habits.filter((i) => i.habit.id !== habitId) });
      await this.refresh();
    },

    async reorder(orderedIds: number[]) {
      const roomId = this.roomId;
      const previous = this.habits;
      const byId = new Map(previous.map((item) => [item.habit.id, item]));
      this._patch(roomId, { habits: orderedIds.map((id) => byId.get(id)!) });
      try {
        await roomsApi.reorderRoomHabits(roomId, orderedIds);
      } catch (error) {
        this._patch(roomId, { habits: previous });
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
      this._patch(this.roomId, { members: this.members.filter((m) => m.user_id !== userId) });
      await this.refresh();
    },

    async setRole(userId: number, role: "admin" | "member") {
      await roomsApi.setMemberRole(this.roomId, userId, role);
      const member = this.members.find((m) => m.user_id === userId);
      if (member) member.role = role;
      this._touch();
      await this.refresh();
    },

    async transferOwnership(userId: number) {
      await roomsApi.transferOwnership(this.roomId, userId);
      const roomId = this.roomId;
      await this._sync(roomId, async () => ({ room: await roomsApi.getRoom(roomId) }));
      await this.refresh();
    },

    async updateRoom(form: RoomSettingsForm) {
      const room = await roomsApi.updateRoom(this.roomId, form);
      this._patch(this.roomId, { room });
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
      this._touch();
      return result.invite_code;
    },

    async deleteRoom() {
      await roomsApi.deleteRoom(this.roomId);
      this._forget(this.roomId);
    },
  },
});
