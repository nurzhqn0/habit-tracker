import { expect, test } from "@playwright/test";
import { friendInviteTarget } from "../app/composables/friendInviteTarget";

test("a friend start_param routes to the join page", () => {
  expect(friendInviteTarget("friend_Ab3-_xY9")).toBe("/app/friends/join/Ab3-_xY9");
});

test("empty, traversing or foreign start_params are ignored", () => {
  for (const param of [undefined, "", "friend_", "friend_../admin", "friend_a/b", "friend_a b", "friend_a?x=1", "join_abc"]) {
    expect(friendInviteTarget(param)).toBeNull();
  }
});
