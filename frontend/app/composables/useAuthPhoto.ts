/** The signed-in user's photo, withheld until mounted: an image that 404s before
 *  hydration never fires the error event UAvatar needs to fall back to initials. */
export function useAuthPhoto() {
  const auth = useAuthStore();
  const mounted = ref(false);
  onMounted(() => {
    mounted.value = true;
  });
  return computed(() => (mounted.value ? (auth.user?.photo_url ?? undefined) : undefined));
}
