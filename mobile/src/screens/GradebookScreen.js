import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorBanner from '../components/ErrorBanner';
import ErrorState from '../components/ErrorState';
import FilterChips from '../components/FilterChips';
import LoadingState from '../components/LoadingState';
import ScreenHeader from '../components/ScreenHeader';
import SearchBar from '../components/SearchBar';
import StudentRow from '../components/StudentRow';
import { FILTER_BY_KEY, GRADEBOOK_FILTERS, SEARCH_DEBOUNCE_MS } from '../constants/gradebook';
import { colors, spacing, type } from '../constants/theme';
import { useCourse } from '../hooks/CourseProvider';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useGradebook } from '../hooks/useGradebook';
import { useLargeText } from '../hooks/useLargeText';
import { pluralize } from '../utils/format';

export default function GradebookScreen({ navigation, route }) {
  const [searchText, setSearchText] = useState('');
  const [filterKey, setFilterKey] = useState('all');
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const stacked = useLargeText();
  const { assessmentsById } = useCourse();

  // The Overview screen can deep-link into a filter (e.g. "Review students below 60%").
  const requestedFilter = route.params?.filter;
  const requestNonce = route.params?.nonce;
  useEffect(() => {
    if (requestedFilter && FILTER_BY_KEY[requestedFilter]) {
      setFilterKey(requestedFilter);
      setSearchText('');
    }
  }, [requestedFilter, requestNonce]);

  const search = useDebouncedValue(searchText.trim(), SEARCH_DEBOUNCE_MS);
  const { status, items, pagination, error, isRefreshing, refreshError, isLoadingMore, loadMoreError, retry, refresh, loadMore } =
    useGradebook({ search, filterKey });

  const openStudent = useCallback((student) => navigation.navigate('StudentDetail', { student }), [navigation]);

  const toggleExpanded = useCallback((id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const renderItem = useCallback(
    ({ item }) => (
      <StudentRow
        student={item}
        assessmentsById={assessmentsById}
        expanded={expandedIds.has(item.id)}
        onToggle={toggleExpanded}
        onOpen={openStudent}
        stacked={stacked}
      />
    ),
    [assessmentsById, expandedIds, toggleExpanded, openStudent, stacked],
  );

  const resetFilters = () => {
    setSearchText('');
    setFilterKey('all');
  };

  const filtering = filterKey !== 'all' || searchText.trim() !== '';
  const total = pagination?.total ?? 0;

  // Kept as an element (not an inline component) so the search field keeps focus while typing.
  const header = useMemo(
    () => (
      <View style={styles.controls}>
        <SearchBar value={searchText} onChangeText={setSearchText} />
        <FilterChips options={GRADEBOOK_FILTERS} selectedKey={filterKey} onSelect={setFilterKey} />
        {refreshError ? (
          <ErrorBanner message="Couldn't refresh. Showing the students already loaded." onRetry={refresh} />
        ) : null}
        {status === 'ready' ? (
          <Text style={styles.count} accessibilityLiveRegion="polite">
            {total === 0 ? 'No matching students' : `Showing ${items.length} of ${pluralize(total, 'student')}`}
          </Text>
        ) : null}
      </View>
    ),
    [searchText, filterKey, refreshError, refresh, status, total, items.length],
  );

  let empty = null;
  if (status === 'loading') {
    empty = <LoadingState message="Loading students…" />;
  } else if (status === 'error') {
    empty = <ErrorState title="Couldn't load students" error={error} onRetry={retry} />;
  } else if (items.length === 0) {
    empty = (
      <EmptyState
        title="No students found"
        message={filtering ? 'Try a different name or filter.' : 'There are no students to show.'}
        actionLabel={filtering ? 'Clear search and filters' : undefined}
        onAction={resetFilters}
      />
    );
  }

  let footer = null;
  if (status === 'ready' && items.length > 0) {
    if (isLoadingMore) {
      footer = (
        <View style={styles.footer} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.footerText}>Loading more students…</Text>
        </View>
      );
    } else if (loadMoreError) {
      footer = (
        <View style={styles.footerError}>
          <ErrorBanner message="Couldn't load more students. The ones above are still available." onRetry={() => loadMore({ force: true })} />
        </View>
      );
    } else if (pagination?.hasNextPage) {
      footer = (
        <View style={styles.footer}>
          <Button label="Load more students" variant="secondary" onPress={() => loadMore({ force: true })} />
        </View>
      );
    } else {
      footer = (
        <View style={styles.footer}>
          <Text style={styles.footerText}>All {pluralize(total, 'student')} loaded</Text>
        </View>
      );
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Gradebook" subtitle="Tap a student for details" />
      <FlatList
        data={items}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        extraData={expandedIds}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={() => loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={8}
        windowSize={7}
        contentContainerStyle={styles.listContent}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  listContent: { paddingBottom: spacing.xxl },
  controls: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  count: { ...type.captionStrong },
  footer: { padding: spacing.lg, alignItems: 'center', gap: spacing.sm },
  footerText: { ...type.caption, textAlign: 'center' },
  footerError: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
