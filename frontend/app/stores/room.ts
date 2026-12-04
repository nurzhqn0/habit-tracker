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
import { todayKey } from "~/composables/useDates";

/** State of the room currently open at /app/rooms/:id, shared by the
 *  room page and its tab/modal components. */
export const useRoomStore = defineStore("room", {
  state: () => ({
    roomId: 0,
    room: null as Room | null,
    habits: [] as RoomHabitWithLink[],
    members: [] as RoomMember[],
    loading: true,
    sort: "manual" as RoomSort,
    from: "",
    to: "",
  }),
  getters: {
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
    async load(roomId: number, range?: { from: string; to: string }) {
      const view = useRoomViewStore();
      this.roomId = roomId;
      if (range) {
        this.from = range.from;
        this.to = range.to;
      }
      // Seed from the room card the user tapped so the title shows instantly.
      this.room = view.viewedRoom?.id === roomId ? view.viewedRoom : null;
      this.habits = [];
      this.members = [];
      this.loading = true;
      try {
        this.room = await roomsApi.getRoom(roomId);
        await this.refresh();
      } finally {
        this.loading = false;
      }
    },

    async setRange(from: string, to: string) {
      this.from = from;
      this.to = to;
      if (this.roomId) {
        this.habits = await roomsApi.listRoomHabits(this.roomId, { from, to });
      }
    },

    async refresh() {
      const range = this.from && this.to ? { from: this.from, to: this.to } : undefined;
      [this.habits, this.members] = await Promise.all([
        roomsApi.listRoomHabits(this.roomId, range),
        roomsApi.listMembers(this.roomId),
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
    },

    async toggle(roomHabitId: number, date: string) {
      const item = this.habits.find((i) => i.habit.id === roomHabitId);
      const previous = item?.entries[date];
      if (item) item.entries[date] = previous === 2 ? 0 : 2; // optimistic guess
      try {
        const change = await roomsApi.toggleRoomHabitEntry(this.roomId, roomHabitId, date);
        this._applyChange(roomHabitId, change);
      } catch (error) {
        if (item) {
          if (previous === undefined) delete item.entries[date];
          else item.entries[date] = previous;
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
      await this.refresh();
    },

    async reorder(orderedIds: number[]) {
      const previous = this.habits;
      const byId = new Map(previous.map((item) => [item.habit.id, item]));
      this.habits = orderedIds.map((id) => byId.get(id)!);
      try {
        await roomsApi.reorderRoomHabits(this.roomId, orderedIds);
      } catch (error) {
        this.habits = previous;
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

    async removeMember(userId: number) {
      await roomsApi.removeMember(this.roomId, userId);
      // Leaving the room ourselves revokes access — skip the refetch.
      if (userId !== useAuthStore().user?.id) await this.refresh();
    },

    async setRole(userId: number, role: "admin" | "member") {
      await roomsApi.setMemberRole(this.roomId, userId, role);
      await this.refresh();
    },

    async transferOwnership(userId: number) {
      await roomsApi.transferOwnership(this.roomId, userId);
      this.room = await roomsApi.getRoom(this.roomId);
      await this.refresh();
    },

    async updateRoom(form: RoomSettingsForm) {
      this.room = await roomsApi.updateRoom(this.roomId, form);
    },

    async rotateInvite() {
      const result = await roomsApi.rotateInvite(this.roomId);
      if (this.room) this.room.invite_code = result.invite_code;
      return result.invite_code;
    },

    async deleteRoom() {
      await roomsApi.deleteRoom(this.roomId);
    },
  },
});
