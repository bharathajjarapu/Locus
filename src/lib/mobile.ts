import { useCallback, useSyncExternalStore } from "react";

// Watches the phone breakpoint or a supplied media query.
export function useMobile(query = "(width < 48rem)") {
  const subscribe = useCallback((listener: () => void) => {
    const media = matchMedia(query);
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [query]);
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}
