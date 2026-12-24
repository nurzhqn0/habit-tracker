# 48: Delete room lives in Room settings

## Goal
The room header no longer has a permanent red delete icon next to Room settings. The owner deletes a room from the Room settings dialog.

## Scope
- In: a "Delete room" button in the Room settings dialog, for the room owner only, and removal of the header icon.
- Out: the text of the confirmation, Leave room, the other header buttons.

## Design
- No migration, endpoint or package.
- `RoomsSettingsModal` shows the button below the switches when `store.isOwner` and emits `delete`. The room page opens the existing confirmation. Room settings stays open under it, so Cancel returns to it with unsaved edits kept.
- Confirming closes both dialogs. If the request fails, the room stays open and a toast says so.

## Done check
`frontend/e2e/phone-layout.spec.ts`, "Delete room is in Room settings, behind a confirmation", red before the change. "a room that could not be deleted stays open and says so" covers a failed request, and another test holds that an admin who is not the owner gets no Delete room.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify`: as the owner, open a room, open Room settings, press Delete room, Cancel, then Delete room and confirm. The app lands on Rooms without that room.

## Deploy notes
None.
