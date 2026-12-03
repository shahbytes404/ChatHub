import { startTransition, useDeferredValue, useEffect, useState } from "react";
import type { MessageSearchResult, SidebarMode } from "../core/models";
import { chatApi } from "../core/chat-api";

interface UseMessageSearchOptions {
  sidebarMode: SidebarMode;
  listSearchOpen: boolean;
}

export function useMessageSearch({
  sidebarMode,
  listSearchOpen,
}: UseMessageSearchOptions) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MessageSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  useEffect(() => {
    const trimmed = deferredSearchQuery.trim();

    if (!(sidebarMode === "search" || listSearchOpen)) {
      return;
    }

    if (!trimmed) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;

    setSearchLoading(true);

    const timeoutId = window.setTimeout(async () => {
      try {
        const results = await chatApi.searchMessages(trimmed);

        if (!cancelled) {
          startTransition(() => {
            setSearchResults(results);
          });

          setSearchLoading(false);
        }
      } catch {
        if (!cancelled) {
          setSearchResults([]);
          setSearchLoading(false);
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [listSearchOpen, deferredSearchQuery, sidebarMode]);

  const clearSearch = () => {
    setSearchQuery("");
    setSearchResults([]);
    setSearchLoading(false);
  };

  return {
    searchQuery,
    setSearchQuery,
    searchResults,
    searchLoading,
    clearSearch,
  };
}
