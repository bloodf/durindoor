import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { requestSettings } from "@/store/settingsStore";
import { ACCOUNT_PAGE_SIZE_OPTIONS, shouldResetPage } from "./utils";
import {
  DEFAULT_QUOTA_FILTER_STATE,
  normalizeProviderFilter,
  normalizeAccountFilter,
  normalizeQuotaSortMode,
  normalizeExpiringFirst,
  normalizePageSize,
  normalizePage,
  normalizeQuotaFilterState,
  readStoredQuotaFilterState,
  writeStoredQuotaFilterState,
  hasQuotaFilterSearchParams,
  readQuotaFilterState,
  writeQuotaFilterState,
  buildQuotaFilterSearch,
  getCurrentSearchParams,
  readPendingQuotaFilterNavigation,
  isSameFilterState } from
"./filterState";

/** Filter, sort and paging controls synced with the URL, localStorage and saved settings. */
export function useQuotaFilters() {
  const pathname = usePathname();
  const router = useRouter();
  const query = useSearchParams().toString();
  // Equivalent router snapshots must not restart an in-flight settings read.
  const searchParams = useMemo(() => new URLSearchParams(query), [query]);
  const [initialFilterState] = useState(() => readQuotaFilterState(searchParams));
  const [hasHydratedSavedState, setHasHydratedSavedState] = useState(false);
  const [providerFilter, setProviderFilter] = useState(
    initialFilterState.providerFilter
  );
  const [accountFilter, setAccountFilter] = useState(
    initialFilterState.accountFilter
  );
  const [quotaSortMode, setQuotaSortMode] = useState(
    initialFilterState.quotaSortMode
  );
  const [expiringFirst, setExpiringFirst] = useState(
    initialFilterState.expiringFirst
  );
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [page, setPage] = useState(initialFilterState.page);
  const [pageSize, setPageSize] = useState(initialFilterState.pageSize);
  const [customPageSizeModeState, setCustomPageSizeMode] = useState(
    !ACCOUNT_PAGE_SIZE_OPTIONS.includes(initialFilterState.pageSize)
  );
  const [customPageSizeInput, setCustomPageSizeInput] = useState(
    String(initialFilterState.pageSize)
  );
  // Which origin supplied the active snapshot. Recorded from the branch that was
  // taken, never inferred by comparing values, and cleared by any manual edit.
  const [filterSource, setFilterSource] = useState("");
  const filterStateRef = useRef(initialFilterState);
  const lastSyncedQueryRef = useRef(searchParams.toString());
  const hasLocalFilterInteractionRef = useRef(false);
  const pendingWrite = useRef(null);
  const hydratingFromUrlRef = useRef(false);

  const filterState = useMemo(
    () => ({
      providerFilter,
      accountFilter,
      quotaSortMode,
      expiringFirst,
      pageSize,
      page
    }),
    [providerFilter, accountFilter, quotaSortMode, expiringFirst, pageSize, page]
  );

  useEffect(() => {
    filterStateRef.current = normalizeQuotaFilterState(filterState);
  }, [filterState]);

  const applyFilterStateToControls = useCallback((state) => {
    const normalizedState = normalizeQuotaFilterState(state);
    filterStateRef.current = normalizedState;
    setProviderFilter(normalizedState.providerFilter);
    setAccountFilter(normalizedState.accountFilter);
    setQuotaSortMode(normalizedState.quotaSortMode);
    setExpiringFirst(normalizedState.expiringFirst);
    setPageSize(normalizedState.pageSize);
    setCustomPageSizeInput(String(normalizedState.pageSize));
    setPage(normalizedState.page);
    return normalizedState;
  }, []);

  const replaceQuotaFilterUrl = useCallback(
    (state) => {
      const params = buildQuotaFilterSearch(
        getCurrentSearchParams(searchParams),
        state
      );
      const query = params.toString();
      lastSyncedQueryRef.current = query;
      const targetUrl = query ? `${pathname}?${query}` : pathname;
      // Next navigation also respects the Storybook virtual application boundary.
      router.replace(targetUrl, { scroll: false });
    },
    [pathname, searchParams, router]
  );

  const applyQuotaFilterState = useCallback(
    (nextState, { userInitiated = true } = {}) => {
      if (userInitiated) hasLocalFilterInteractionRef.current = true;
      const normalizedState = applyFilterStateToControls(nextState);
      // Only explicit filter changes may PATCH settings. A failed read, URL
      // hydration or an unavailable provider must not overwrite preferences.
      if (userInitiated) {
        setFilterSource("");
        // Serialize explicit edits so a slow PATCH cannot overwrite a later choice.
        const save = () => writeQuotaFilterState(normalizedState);
        pendingWrite.current = pendingWrite.current ? pendingWrite.current.then(save) : save();
      }
      replaceQuotaFilterUrl(normalizedState);
      return normalizedState;
    },
    [applyFilterStateToControls, replaceQuotaFilterUrl]
  );

  useEffect(() => {
    if (hasHydratedSavedState) return;

    let cancelled = false;
    requestSettings({ cache: "no-store" }).
    then((res) => res.ok ? res.json() : null).
    catch((error) => {
      if (!cancelled) console.error("Error reading quota filter preference:", error);
      return null;
    }).
    then((settings) => {
      if (cancelled) return;
      if (hasLocalFilterInteractionRef.current) return;
      // A null preference must not interrupt hydration from the URL or local cache.
      const dbFilterState = normalizeQuotaFilterState(
        settings?.quotaTrackerState ?? {}
      );
      const currentParams = getCurrentSearchParams(searchParams);
      const navigationParams = readPendingQuotaFilterNavigation();
      const sourceParams = navigationParams || currentParams;
      const urlHasFilterState = hasQuotaFilterSearchParams(sourceParams);
      const storedFilterState = readStoredQuotaFilterState();
      const nextFilterState = urlHasFilterState ?
      readQuotaFilterState(sourceParams) :
      storedFilterState || dbFilterState;
      const normalizedState = applyFilterStateToControls(nextFilterState);
      setFilterSource(urlHasFilterState
        ? "url"
        : storedFilterState
          ? "browser"
          : settings?.quotaTrackerState != null ? "server" : "default");
      if (navigationParams || !urlHasFilterState) {
        replaceQuotaFilterUrl(normalizedState);
      }
    }).
    finally(() => {
      if (cancelled) return;
      // The router can still expose the old query while replace() is pending.
      // Finishing hydration is not navigation back to that query.
      lastSyncedQueryRef.current = searchParams.toString();
      setHasHydratedSavedState(true);
    });

    return () => {
      cancelled = true;
    };
  }, [applyFilterStateToControls, hasHydratedSavedState, replaceQuotaFilterUrl, searchParams]);

  useEffect(() => {
    if (!hasHydratedSavedState) return;
    const currentParams = getCurrentSearchParams(searchParams);
    const currentQuery = currentParams.toString();

    if (currentQuery === lastSyncedQueryRef.current) return;

    lastSyncedQueryRef.current = currentQuery;

    if (!hasQuotaFilterSearchParams(currentParams)) {
      const storedFilterState = readStoredQuotaFilterState();
      if (!storedFilterState) return;

      if (!isSameFilterState(filterStateRef.current, storedFilterState)) {
        hydratingFromUrlRef.current = true;
        applyFilterStateToControls(storedFilterState);
        setFilterSource("browser");
      }
      replaceQuotaFilterUrl(storedFilterState);
      return;
    }

    const nextFilterState = readQuotaFilterState(currentParams);
    if (isSameFilterState(filterStateRef.current, nextFilterState)) return;

    hydratingFromUrlRef.current = true;
    applyFilterStateToControls(nextFilterState);
    setFilterSource("url");
  }, [applyFilterStateToControls, hasHydratedSavedState, replaceQuotaFilterUrl, searchParams]);

  useEffect(() => {
    if (!hasHydratedSavedState) return;

    if (hydratingFromUrlRef.current) {
      hydratingFromUrlRef.current = false;
      writeStoredQuotaFilterState(filterStateRef.current);
      return;
    }

    writeStoredQuotaFilterState(filterState);
    const params = buildQuotaFilterSearch(
      getCurrentSearchParams(searchParams),
      filterState
    );
    const query = params.toString();
    const currentQuery = getCurrentSearchParams(searchParams).toString();
    lastSyncedQueryRef.current = query;

    if (query === currentQuery) return;
    replaceQuotaFilterUrl(filterState);
  }, [filterState, hasHydratedSavedState, replaceQuotaFilterUrl, searchParams]);

  const updateProviderFilter = useCallback(
    (nextValue) => {
      const nextFilter = normalizeProviderFilter(nextValue);
      applyQuotaFilterState({
        ...filterState,
        providerFilter: nextFilter,
        page: shouldResetPage(providerFilter, nextFilter) ? 1 : page
      });
      setProviderMenuOpen(false);
    },
    [applyQuotaFilterState, filterState, page, providerFilter]
  );

  const updateAccountFilter = useCallback(
    (nextValue) => {
      const nextFilter = normalizeAccountFilter(nextValue);
      applyQuotaFilterState({
        ...filterState,
        accountFilter: nextFilter,
        page: shouldResetPage(accountFilter, nextFilter) ? 1 : page
      });
    },
    [accountFilter, applyQuotaFilterState, filterState, page]
  );

  const updateQuotaSortMode = useCallback(
    (nextValue) => {
      const nextMode = normalizeQuotaSortMode(nextValue);
      applyQuotaFilterState({
        ...filterState,
        quotaSortMode: nextMode,
        page: shouldResetPage(quotaSortMode, nextMode) ? 1 : page
      });
    },
    [applyQuotaFilterState, filterState, page, quotaSortMode]
  );

  const updateExpiringFirst = useCallback(
    (nextValue) => {
      const nextEnabled = normalizeExpiringFirst(nextValue);
      applyQuotaFilterState({
        ...filterState,
        expiringFirst: nextEnabled,
        page: shouldResetPage(expiringFirst, nextEnabled) ? 1 : page
      });
    },
    [applyQuotaFilterState, expiringFirst, filterState, page]
  );

  const updatePageSize = useCallback(
    (nextValue) => {
      const nextPageSize = normalizePageSize(nextValue);
      applyQuotaFilterState({
        ...filterState,
        pageSize: nextPageSize,
        page: shouldResetPage(pageSize, nextPageSize) ? 1 : page
      });
    },
    [applyQuotaFilterState, filterState, page, pageSize]
  );

  const updatePage = useCallback(
    (nextPage) => {
      applyQuotaFilterState({
        ...filterState,
        page: normalizePage(nextPage)
      });
    },
    [applyQuotaFilterState, filterState]
  );

  const isDefaultFilterState = useMemo(
    () => isSameFilterState(filterState, DEFAULT_QUOTA_FILTER_STATE),
    [filterState]
  );

  // An explicit reset writes once. An already default view writes nothing, so
  // navigating back to it never issues a redundant preference request.
  const resetFilters = useCallback(() => {
    if (isSameFilterState(filterStateRef.current, DEFAULT_QUOTA_FILTER_STATE)) return false;
    applyQuotaFilterState(DEFAULT_QUOTA_FILTER_STATE);
    return true;
  }, [applyQuotaFilterState]);

  return {
    filterSource,
    isDefaultFilterState,
    resetFilters,
    initialFilterState,
    hasHydratedSavedState,
    providerFilter,
    accountFilter,
    quotaSortMode,
    expiringFirst,
    page,
    setPage,
    pageSize,
    customPageSizeModeState,
    setCustomPageSizeMode,
    customPageSizeInput,
    setCustomPageSizeInput,
    filterState,
    applyQuotaFilterState,
    updateProviderFilter,
    updateAccountFilter,
    updateQuotaSortMode,
    updateExpiringFirst,
    updatePageSize,
    updatePage
  };
}
